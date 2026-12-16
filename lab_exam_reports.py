"""Private, bounded exam statistics and score-only CSV / portrait PDF reports."""
from __future__ import annotations

import csv
import io
import math
import exam_system
import exam_curves
import statistics
import threading
from datetime import datetime, timezone
from html import escape
from pathlib import Path

MAX_ROWS = 10000
PDF_LIMIT = 20 * 1024 * 1024
_font_lock = threading.Lock()


def finite(value, default=0):
    return float(value) if type(value) in {int, float} and math.isfinite(value) else default


def rank(seed, email):
    # Same non-security presentation ordering as the browser (UTF-8 FNV-1a).
    value = 2166136261
    for byte in (seed + email).encode('utf-8'):
        value = ((value ^ byte) * 16777619) & 0xffffffff
    return value


def build(assignment, students, class_name='', seed='', options=None):
    from lab_exams import pause_events
    options = options or {}
    selected_ids = options.get('attemptSelection', {})
    members = set(options['studentEmails']) if options.get('studentEmails') is not None else None
    status_filter = options.get('status', 'all')
    search = str(options.get('search', '')).casefold()
    rows, cohort, included = [], [], []
    ordered = sorted(students, key=lambda s: (rank(seed, s['email']), s['email'])) if seed else students
    for index, student in enumerate(ordered):
        attempts = student.get('attempts', [])
        label = f'Student {index+1:02d}' if seed else student['name']
        latest_status = attempts[-1].get('status') if attempts else 'not_started'
        if members is not None and student['email'] not in members:
            continue
        if status_filter != 'all' and latest_status != status_filter:
            continue
        if search and search not in (label if seed else student['name']+' '+student['email']).casefold():
            continue
        included.append(student)
        student_rows, candidates = [], []
        for number, attempt in enumerate(attempts or [{}], 1):
            maximum = finite(attempt.get('effectiveTotalPoints',attempt.get('totalPoints'))) if attempt.get('effectiveTotalPoints',attempt.get('totalPoints')) is not None else finite((attempt.get('quiz') or assignment.get('quiz') or {}).get('totalPoints'))
            score = finite(attempt.get('score'), None)
            percent = score * 100 / maximum if score is not None and maximum > 0 else None
            raw_percent = percent
            if percent is not None and assignment.get('examCurve'):
                percent = exam_curves.apply_percent(percent,assignment)
            complete = attempt.get('status') in {'submitted', 'closed'}
            eligible = complete and not attempt.get('gradingExcluded') and not attempt.get('gradingPending') and raw_percent is not None and 0 <= raw_percent <= 100
            row = {'email': '' if seed else student['email'], 'name': label, 'studentId':'' if seed else student.get('student_id',''),
                   'studentKey': student['email'] if not seed else f'anonymous-{index+1}', 'attemptId': attempt.get('id', ''),
                   'attempt': number if attempts else 0, 'status': attempt.get('status', 'not_started'), 'score': score, 'maximum': maximum, 'percent': percent, 'rawPercent':raw_percent,
                   'gradingPending': bool(attempt.get('gradingPending')), 'released': bool(attempt.get('scoresReleasedAt')),
                   'activeSeconds': max(0, finite(attempt.get('durationSeconds'))), 'elapsedSeconds': max(0, finite(attempt.get('elapsedSeconds'))),
                   'pauseCount': attempt.get('pauseCount', len(pause_events(attempt))), 'startedAt': attempt.get('startedAt'),
                   'endedAt': attempt.get('submittedAt') or attempt.get('endedAt'), 'enrolled': bool(student.get('enrolled')), 'inCohort': False, 'selected': False}
            rows.append(row); student_rows.append(row)
            if eligible:
                candidates.append(row)
        reference = selected_ids.get(student['email'],exam_system.settings(assignment)['attemptPolicy'])
        if reference in {'latest','average'}:
            chosen=candidates[-1] if candidates else student_rows[-1]
        elif reference in {'highest', 'best'}:
            chosen = max(reversed(candidates), key=lambda r: r['percent'], default=student_rows[-1])
        else:
            chosen = next((r for r in student_rows if r['attemptId'] == reference), None)
            if chosen is None:
                raise ValueError('The selected attempt is unavailable')
        recorded=statistics.fmean(r['percent'] for r in candidates) if reference=='average' and candidates else chosen['percent']
        chosen['recordedPercent']=recorded
        chosen['selected'] = True
        if student.get('enrolled') and any(row is chosen for row in candidates):
            chosen['inCohort'] = True; cohort.append({**chosen,'percent':recorded} if reference=='average' else chosen)
    values = [r['percent'] for r in cohort]
    mean = statistics.fmean(values) if values else None
    median = statistics.median(values) if values else None
    deviation = statistics.pstdev(values) if values else None
    low = min(0, math.floor((mean-deviation)/10)*10) if values else 0
    high = max(100, math.ceil((mean+deviation)/10)*10) if values else 100
    bins = [0]*10
    for value in values:
        bins[min(9, int(value//10))] += 1
    curve = []
    if len(values) > 1 and deviation > 0:
        peak = min(len(values)*10/(deviation*math.sqrt(2*math.pi)), len(values))
        for x in sorted({low+(high-low)*i/160 for i in range(161)} | {mean}):
            z = (x-mean)/deviation
            y = peak*math.exp(-.5*z*z) if abs(z)<40 else 0
            curve.append([x,y])
    counts = {}
    for row in cohort:
        bucket = min(9, int(row['percent']//10)); counts[bucket] = counts.get(bucket, 0)+1
        row['plotY'] = counts[bucket]-.5
    return {'examName': assignment.get('name', 'Exam'), 'className': class_name, 'generatedAt': datetime.now(timezone.utc).isoformat(),
            'anonymous': bool(seed), 'includeHistory': bool(options.get('includeHistory')), 'scopeLabel': options.get('scopeLabel', 'All students'),
            'rows': rows, 'cohort': cohort, 'bins': bins, 'curve': curve, 'scoreCurve':exam_curves.describe(assignment),
            'statistics': {'count': len(values), 'mean': mean, 'median': median, 'stddev': deviation,
                           'min': min(values) if values else None, 'max': max(values) if values else None,
                           'axisMin': low, 'axisMax': high, 'yMax': max([1, *bins, *(p[1] for p in curve)])*1.2,
                           'filteredCount': len(included), 'totalAttempts': sum(bool(row['attempt']) for row in rows),
                           'enrolledCount': sum(bool(s.get('enrolled')) for s in included),
                           'pendingCount': sum(any(a.get('gradingPending') for a in s.get('attempts', [])) for s in included if s.get('enrolled'))},
            'cohortNote': 'Only the filtered student group is included. The configured highest/latest/average policy selects the recorded grade per enrolled student; individual attempt selections override it. Population standard deviation. Ungraded selected attempts are excluded from statistics, not counted as zero. Score curve: '+exam_curves.describe(assignment)+'. Original question scores are retained.'}


def export_rows(report):
    return report['rows'] if report.get('includeHistory') else [r for r in report['rows'] if r['selected']]


def iso(value):
    try:
        return datetime.fromtimestamp(float(value), timezone.utc).isoformat(timespec='seconds') if value else ''
    except (ValueError, TypeError, OverflowError, OSError):
        return ''


def csv_bytes(report):
    if len(export_rows(report)) > MAX_ROWS:
        raise ValueError(f'Export at most {MAX_ROWS:,} attempts at a time')
    stream = io.StringIO(newline='')
    writer = csv.writer(stream)
    writer.writerow(['Exam','Class','Student','Student ID','Email','Attempt','Status','Score','Maximum','Percent','Recorded grade percent','Manual grading pending','Scores released','Active seconds','Elapsed seconds','Pause count','Started UTC','Ended UTC','Included in class statistics','Class mean percent','Class median percent','Population SD','Raw percent','Score curve'])
    def safe(value):
        if isinstance(value, str) and value.lstrip().startswith(('=','+','-','@')):
            return "'"+value
        return value if value is not None else ''
    stats = report['statistics']
    for row in export_rows(report):
        writer.writerow([safe(v) for v in [report['examName'],report['className'],row['name'],row.get('studentId',''),row['email'],row['attempt'],row['status'],row['score'],row['maximum'],row['percent'],row.get('recordedPercent',row['percent']),row['gradingPending'],row['released'],row['activeSeconds'],row['elapsedSeconds'],row['pauseCount'],iso(row['startedAt']),iso(row['endedAt']),row['inCohort'],stats['mean'],stats['median'],stats['stddev'],row.get('rawPercent',row['percent']),report.get('scoreCurve','none')]])
    return ('\ufeff'+stream.getvalue()).encode('utf-8')


def pdf_bytes(report):
    if len(export_rows(report)) > 3000:
        raise ValueError('Export at most 3,000 attempts to PDF; use CSV for larger records')
    from matplotlib import get_data_path
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.graphics.shapes import Drawing, Rect, Line, PolyLine, Circle, String
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, LongTable, TableStyle, PageBreak
    with _font_lock:
        if 'ExamReport' not in pdfmetrics.getRegisteredFontNames():
            fonts = Path(get_data_path())/'fonts'/'ttf'
            for suffix, file in [('', 'DejaVuSans.ttf'), ('-Bold', 'DejaVuSans-Bold.ttf')]:
                pdfmetrics.registerFont(TTFont('ExamReport'+suffix, str(fonts/file)))
            pdfmetrics.registerFontFamily('ExamReport', normal='ExamReport', bold='ExamReport-Bold')
    glyphs = pdfmetrics.getFont('ExamReport').face.charToGlyph
    def clean(value):
        return ''.join(c if ord(c) in glyphs and ord(c)>=32 else ' ' for c in str(value or ''))
    body = ParagraphStyle('Body', fontName='ExamReport', fontSize=9, leading=14, textColor=colors.HexColor('#25384b'), spaceAfter=8)
    title = ParagraphStyle('Title', parent=body, fontName='ExamReport-Bold', fontSize=24, leading=29, spaceAfter=12)
    heading = ParagraphStyle('Heading', parent=body, fontName='ExamReport-Bold', fontSize=13, leading=18, spaceAfter=9)
    small = ParagraphStyle('Small', parent=body, fontSize=7.4, leading=10, textColor=colors.HexColor('#576a7c'))
    cell = ParagraphStyle('Cell', parent=small, fontSize=7, leading=10, splitLongWords=True)
    def p(text, style=body): return Paragraph(escape(clean(text)), style)
    def percent(value): return f'{value:.1f}%' if value is not None else 'N/A'
    def duration(value): return f'{int(value)//60}:{int(value)%60:02d}'
    stats = report['statistics']; width = 528
    story = [p('EAGLEIDE  /  ASSESSMENT REPORT', small),p(report['examName'],title),p(report['className'] or 'Class score report'),p('Student group: '+report.get('scopeLabel','All students'),small),
             p('Generated '+report['generatedAt'][:19].replace('T',' ')+' UTC'+('  |  Anonymous presentation copy' if report['anonymous'] else '  |  Private teacher copy'),small),Spacer(1,12)]
    metrics = [(percent(stats['mean']),'CLASS AVERAGE'),(percent(stats['median']),'MEDIAN'),((f'{stats["stddev"]:.1f} pp' if stats['stddev'] is not None else 'N/A'),'POPULATION SD'),
               (str(stats['count']),'GRADED STUDENTS'),(str(stats['enrolledCount']),'ENROLLED'),(str(stats['totalAttempts']),'TOTAL ATTEMPTS')]
    metric_rows = [[Paragraph(f'<b>{escape(value)}</b><br/><font size="7">{label}</font>',heading) for value,label in metrics[i:i+3]] for i in (0,3)]
    table = Table(metric_rows,colWidths=[176]*3)
    table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#f0f5fa')),('BOX',(0,0),(-1,-1),.5,colors.HexColor('#d5e1ec')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),12),('TOPPADDING',(0,0),(-1,-1),12),('BOTTOMPADDING',(0,0),(-1,-1),7)]))
    story += [table,Spacer(1,20),p('Score distribution',heading)]
    drawing=Drawing(width,238); left,bottom,plot_width,plot_height=35,28,478,178
    def x(v):return left+(v-stats['axisMin'])/(stats['axisMax']-stats['axisMin'])*plot_width
    def y(v):return bottom+v/stats['yMax']*plot_height
    for i in range(5):
        tick = i*max(1, math.ceil(stats['yMax']/4))
        if tick>stats['yMax']:continue
        drawing.add(Line(left,y(tick),left+plot_width,y(tick),strokeColor=colors.HexColor('#e3eaf1'),strokeWidth=.5))
        drawing.add(String(left-7,y(tick)-2,str(tick),textAnchor='end',fontName='ExamReport',fontSize=7,fillColor=colors.HexColor('#5b6e81')))
    for i,count in enumerate(report['bins']):
        drawing.add(Rect(x(i*10)+1,bottom,x(i*10+10)-x(i*10)-2,y(count)-bottom,fillColor=colors.HexColor('#b8d7ef'),strokeColor=None))
    if report['curve']:
        drawing.add(PolyLine([v for point in report['curve'] for v in (x(point[0]),y(point[1]))],strokeColor=colors.HexColor('#16866b'),strokeWidth=1.7))
    markers=[]
    if stats['count']:
        markers=[('Average',stats['mean'],'#2267b0'),('Median',stats['median'],'#9a4cbd'),('-1 SD',stats['mean']-stats['stddev'],'#bb7712'),('+1 SD',stats['mean']+stats['stddev'],'#bb7712')]
        for label,value,color in markers:
            drawing.add(Line(x(value),bottom,x(value),bottom+plot_height,strokeColor=colors.HexColor(color),strokeWidth=1,dashArray=[3,2] if 'SD' in label else [5,2]))
    for row in report['cohort']:
        drawing.add(Circle(x(row['percent']),y(row['plotY']),2.5,fillColor=colors.HexColor('#173c60'),strokeColor=colors.white,strokeWidth=.5))
    for tick in range(int(stats['axisMin']),int(stats['axisMax'])+1,20):
        drawing.add(String(x(tick),bottom-13,str(tick)+'%',textAnchor='middle',fontName='ExamReport',fontSize=7))
    drawing.add(String(left,bottom+plot_height+9,'Students',fontName='ExamReport',fontSize=7))
    drawing.add(String(left+plot_width/2,3,'Exam score (%)',textAnchor='middle',fontName='ExamReport',fontSize=8))
    story.append(drawing)
    if markers:
        legend='   |   '.join(f'<font color="{color}"><b>{label}: {value:.1f}%</b></font>' for label,value,color in markers)
        story.append(Paragraph(legend,small))
    story += [p('Bars: students per 10 percentage points. Dots: individual students. Green line: fitted normal reference using the class mean and population SD; it is not a claim that scores follow a normal distribution.',small),p(report['cohortNote'],small)]
    if stats['count']<2 or not stats['stddev']:
        story.append(p('A normal curve requires at least two distinct graded scores. Coincident statistical markers share the same score.',small))
    story += [PageBreak(),p('Complete score register' if report.get('includeHistory') else 'Selected score register',title),p(('All attempt history for the filtered student group.' if report.get('includeHistory') else 'One selected attempt per student in the filtered group; the configured recorded-grade policy applies.')+' Active time excludes pauses; elapsed time includes pauses.',small)]
    rows=[[p(text,cell) for text in ['Student','Try','Status','Score','Percent','Active / elapsed','Pauses']]]
    for row in export_rows(report):
        name=row['name']+(' | '+row['email'] if row['email'] else '')+(' (previous member)' if not row['enrolled'] else '')
        state=row['status']+(' / needs grading' if row['gradingPending'] else '')+(' / released' if row['released'] else '')
        rows.append([p(name,cell),p(row['attempt'] or '-',cell),p(state,cell),p(f"{row['score']:g} / {row['maximum']:g}" if row['score'] is not None else '-',cell),p(percent(row['percent']),cell),p(duration(row['activeSeconds'])+' / '+duration(row['elapsedSeconds']),cell),p(str(row['pauseCount']),cell)])
    if len(rows)==1:rows.append([p('No attempts recorded.',cell)]+['']*6)
    register=LongTable(rows,colWidths=[158,30,94,64,50,90,42],repeatRows=1,hAlign='LEFT')
    register.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e2edf6')),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f6f8fb')]),('LINEBELOW',(0,0),(-1,0),.8,colors.HexColor('#8bacc7')),('LINEBELOW',(0,1),(-1,-1),.3,colors.HexColor('#dce5ed')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7)]))
    story.append(register)
    details = report.get('details')
    if details and details.get('prepared'):
        story += [PageBreak(), p('Question and skill analysis', title), p(details.get('method', ''), small)]
        if details.get('stale'):
            story.append(p('Coverage is out of date because the exam changed. Prepare it again before relying on these results.', body))
        def analysis_table(headers, values, widths):
            data = [[p(v, cell) for v in headers]] + [[p(v, cell) for v in row] for row in values]
            if len(data) == 1:
                data.append([p('No scored evidence.', cell)] + [''] * (len(headers)-1))
            result = LongTable(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
            result.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e2edf6')),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f6f8fb')]),('VALIGN',(0,0),(-1,-1),'TOP'),('LINEBELOW',(0,0),(-1,-1),.3,colors.HexColor('#dce5ed')),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
            return result
        for field, heading_text in [('skills', 'Skill coverage and performance'), ('topics', 'Topic coverage and performance')]:
            values = [[item['name'], percent(item['coveragePercent']), str(item['questions']), percent(item['meanPercent']), str(item['students'])] for item in details['breakdown'][field]]
            story += [p(heading_text, heading), analysis_table(['Name','Coverage','Questions','Class result','Students'], values, [210,75,75,93,75]), Spacer(1,16)]
        values = [[q['question'], ', '.join(q['skills']), ', '.join(q['topics']), str(q['tested']), str(q['graded']), percent(q['meanPercent'])] for q in details['questions']]
        story += [p('Question performance', heading), analysis_table(['Question / version','Skills','Topics','Tested','Scored','Average'], values, [165,95,95,55,55,63]), Spacer(1,16), p('Student skill and topic profiles', heading), p('Untested items were not received and are excluded; pending items have no saved score.', small)]
        for student in details['students']:
            values = [[('Skill: ' if field == 'skills' else 'Topic: ')+item['name'], percent(item['percent']) if item['status']=='scored' else ('Awaiting score' if item['status']=='pending' else 'Coverage unknown' if item['status']=='unknown' else 'Not tested'), str(item['scored'])] for field in ('skills','topics') for item in student[field]]
            story += [p(student['name']+' / attempt '+str(student['attempt']), heading), analysis_table(['Skill or topic','Result','Scored questions'], values, [308,120,100]), Spacer(1,12)]
        narrative = details.get('narrative')
        if narrative:
            story += [PageBreak(), p('AI class report', title), p('Generated '+iso(narrative.get('generatedAt'))+' | '+narrative.get('scope', '')+(' | Results have changed; regenerate for the current group.' if narrative.get('stale') else ''), small)]
            for paragraph in narrative['text'].split('\n'):
                if paragraph.strip(): story.append(p(paragraph))
    elif details is not None:
        story += [PageBreak(), p('Question and skill analysis', title), p('Coverage has not been prepared. Prepare a coverage report in the exam dashboard to add question, skill and student analysis.', body)]
    stream=io.BytesIO()
    def footer(canvas,document):
        canvas.saveState()
        if document.page>1:
            context=clean(report['examName']+' | '+report['className'])
            while pdfmetrics.stringWidth(context,'ExamReport',7)>510:context=context[:-4]+'...'
            canvas.setFont('ExamReport',7);canvas.setFillColor(colors.HexColor('#64778b'));canvas.drawString(42,770,context)
        canvas.setStrokeColor(colors.HexColor('#d8e2eb'));canvas.line(42,36,570,36)
        canvas.setFont('ExamReport',7);canvas.setFillColor(colors.HexColor('#64778b'))
        canvas.drawString(42,24,'EagleIDE  |  '+('Anonymous exam report' if report['anonymous'] else 'Private assessment record'))
        canvas.drawRightString(570,24,f'Page {document.page}');canvas.restoreState()
    document=SimpleDocTemplate(stream,pagesize=letter,rightMargin=42,leftMargin=42,topMargin=38,bottomMargin=48,title=clean(report['examName'])+' - Exam report',author='EagleIDE')
    document.build(story,onFirstPage=footer,onLaterPages=footer)
    result=stream.getvalue()
    if len(result)>PDF_LIMIT:raise ValueError('Exam PDF exceeds 20 MB')
    return result
