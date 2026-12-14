"""Strict, bounded CSV question proposals. Import never writes an exam."""
import csv
import io
import json
import uuid
from flask import request,jsonify,Response

MAX_BYTES=2*1024*1024
COLUMNS=['type','question','points','required','option_a','option_b','option_c','option_d','option_e','option_f','correct_answers','accepted_answers','solution','language','starter_code','steps','response_length','topic','difficulty','options_json','code_snippet','shell_enabled']
TYPES={'multiple_choice','written','coding_response','fill_blank','procedure','text_box'}


def template():
    out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=COLUMNS);writer.writeheader()
    rows=[dict(type='multiple_choice',question='What does this code print?',points=1,option_a='1',option_b='2',correct_answers='B',code_snippet='print(2)',language='python',shell_enabled='false'),dict(type='multiple_choice',question='Select both even numbers.',points=2,option_a='2',option_b='3',option_c='4',correct_answers='A|C'),dict(type='written',question='Explain what this code does.',points=2,solution='Adds one and one, then prints two.',response_length='long',code_snippet='total = 1 + 1\nprint(total)',language='python',shell_enabled='false'),dict(type='coding_response',question='Print two.',points=2,language='python',starter_code='# Write your code here',solution='print(2)'),dict(type='fill_blank',question='One plus one is ___.',points=1,accepted_answers='two|2'),dict(type='procedure',question='Complete the checklist.',points=1,steps='Read the task|Check your work'),dict(type='text_box',question='Instructions for the exam',points=0)]
    writer.writerows(rows)
    return '\ufeff'+out.getvalue()


def instruction_prompt():
    return f"""Create an EagleIDE exam question CSV for this task:
Subject/topics: [replace with subject/topics]
Question count and formats: [replace with count and desired formats]
Student level and wording length: [replace with level and length]

Return only valid comma-delimited UTF-8 CSV, with the following exact header.
Do not wrap the CSV in Markdown fences or add introductory text. Use a CSV writer
if possible. Keep every row the same number of columns. Quote cells containing
commas, double quotes, or newlines; represent each literal double quote inside a
quoted cell as two double quotes. Actual multiline code belongs inside one quoted
CSV cell, not in extra rows. Leave unused cells empty. Do not include sample rows.

{','.join(COLUMNS)}

Supported type values: multiple_choice, written, coding_response, fill_blank,
procedure, text_box. The prompt goes in question (maximum 20,000 characters).
For scored items, points is an integer 1–10000 (default 1). For text_box use 0.
required is true or false; true always includes that item in a random draw.

Multiple choice: fill consecutive option_a through option_f cells, without gaps.
correct_answers contains an option letter (B), or distinct letters separated by |
(A|C) for a multi-select question. Supply 2–20 choices. For more than six choices,
leave all option columns blank and put a JSON array of strings in options_json;
answer letters then run A through T. CSV-escape the JSON quotes too. Option text
can include fenced python/javascript code blocks; each option is at most 8,000
characters. Check correct_answers against the options before returning the file.

Reference code for multiple_choice, written or fill_blank belongs in code_snippet,
with language set to python or javascript. Put raw code there without Markdown
fences. shell_enabled defaults to false: true explicitly allows the student to run
that reference code and requires a nonempty code_snippet. Do not use starter_code
for reference snippets. For coding_response, put editable starter code in
starter_code, use language, and leave code_snippet and shell_enabled blank.

Written: response_length is short or long (default long). Written/coding teacher
solutions belong in solution, separate from student-visible question/reference
code. A coding solution is raw code in its language. Give useful correct solutions;
never put the solution in the student-facing prompt unless the task requires it.
Fill-in: accepted_answers lists accepted alternatives separated by | (maximum 20,
500 characters each). Checklist: steps lists 1–20 steps separated by |; checking
all steps earns full credit and is not verification that work was performed.
Instructions: text_box is display-only and its question contains the instructions.
Optional topic is at most 120 characters; difficulty is an integer 1–10.

Maximum import: 200 items and 2 MB. The existing pool plus imported items must also
fit 200 items. Do not use images, diagrams, IDs, section/variant fields, or unknown
columns. Those require the editor/package importer. Check code, solutions, points,
answer letters, CSV escaping and field lengths. The teacher will preview the CSV,
review it, and save the exam; importing alone does not publish it.
"""


def parse(source,eagle):
    if not isinstance(source,str) or len(source.encode('utf8'))>MAX_BYTES:raise ValueError('CSV must fit within 2 MB')
    reader=csv.DictReader(io.StringIO(source.lstrip('\ufeff'),newline=''),strict=True)
    try:headers=reader.fieldnames or []
    except csv.Error as exc:raise ValueError('Invalid CSV header quoting') from exc
    if len(headers)!=len(set(headers)) or not {'type','question'}<=set(headers) or set(headers)-set(COLUMNS):raise ValueError('Use the template headers, including type and question; duplicate or unknown columns are not allowed')
    questions=[];errors=[]
    try:
        for row in reader:
            if len(questions)+len(errors)>=200:raise ValueError('Import at most 200 question rows')
            if not any(v for v in row.values()):continue
            line=reader.line_num
            try:
                if None in row or any(v is None for v in row.values()):raise ValueError('Row has the wrong number of columns')
                kind=row['type'].strip().lower()
                if kind not in TYPES:raise ValueError('Unsupported question type')
                q={'id':'q'+uuid.uuid4().hex,'type':kind,'question':row['question'],'points':int(row.get('points') or (0 if kind=='text_box' else 1))}
                required=(row.get('required') or '').strip().lower()
                if required not in {'','true','false','yes','no','1','0'}:raise ValueError('required must be true or false')
                q['required']=required in {'true','yes','1'}
                if kind=='multiple_choice':
                    slots=[row.get('option_'+c,'') for c in 'abcdef']
                    if row.get('options_json'):
                        if any(slots):raise ValueError('Use option columns or options_json, not both')
                        options=json.loads(row['options_json'])
                    else:
                        while slots and not slots[-1]:slots.pop()
                        if any(not v for v in slots):raise ValueError('Do not leave gaps between options')
                        options=slots
                    if not isinstance(options,list) or not 2<=len(options)<=20 or any(not isinstance(v,str) or not v.strip() for v in options):raise ValueError('Supply 2–20 nonempty options')
                    answers=(row.get('correct_answers') or '').upper().split('|')
                    if any(len(a.strip())!=1 or not 'A'<=a.strip()<chr(65+len(options)) for a in answers):raise ValueError('correct_answers uses option letters, e.g. B or A|C')
                    indices=[ord(a.strip())-65 for a in answers]
                    if len(set(indices))!=len(indices):raise ValueError('Correct answer letters must be distinct')
                    q['options']=options
                    if len(indices)==1:q['correctAnswer']=indices[0]
                    else:q.update(multiSelect=True,correctAnswers=indices)
                if kind=='fill_blank':q['acceptedAnswers']=[v.strip() for v in (row.get('accepted_answers') or '').split('|') if v.strip()]
                if kind=='procedure':q['steps']=[v.strip() for v in (row.get('steps') or '').split('|') if v.strip()]
                if kind in {'written','coding_response'}:q['solutionExplanation']=row.get('solution') or ''
                if kind=='written':q['responseLength']=row.get('response_length') or 'long'
                if kind=='coding_response':q.update(codeLanguage=row.get('language') or 'python',starterCode=row.get('starter_code') or '')
                snippet=row.get('code_snippet') or ''
                shell=(row.get('shell_enabled') or '').strip().lower()
                if shell not in {'','true','false','yes','no','1','0'}:raise ValueError('shell_enabled must be true or false')
                if snippet or shell in {'true','yes','1'}:
                    if kind not in {'multiple_choice','written','fill_blank'}:raise ValueError('Reference code is supported on multiple_choice, written and fill_blank; coding_response uses starter_code')
                    q.update(codeSnippet=snippet,codeLanguage=row.get('language') or 'python',shellEnabled=shell in {'true','yes','1'})
                if row.get('topic'):q['topic']=row['topic']
                if row.get('difficulty'):q['difficulty']=int(row['difficulty'])
                import exam_builder
                exam_builder.validate({'name':'CSV validation','examTopics':'Imported questions','examDate':'2000-01-01','quiz':{'questions':[q,*([{'id':'validation-response','type':'written','question':'Validation','points':1}] if kind=='text_box' else [])]}},eagle)
                questions.append(q)
            except (ValueError,TypeError,KeyError) as exc:
                errors.append(f'Line {line}: {str(exc)[:200]}')
        if errors:raise ValueError('CSV was not imported. '+'; '.join(errors[:20]))
        if not questions:raise ValueError('CSV has no question rows')
        return questions
    except csv.Error as exc:raise ValueError('Invalid CSV quoting or oversized field') from exc


def register(app,eagle):
    @app.get('/api/exams/questions/template.csv')
    def download_template():
        actor=eagle._assignment_actor(request)
        if not actor or actor.get('role')!='teacher' or actor.get('is_coteacher'):return jsonify(ok=False,error='Teacher access required'),403
        return Response(template(),content_type='text/csv; charset=utf-8',headers={'Content-Disposition':'attachment; filename="exam-questions-template.csv"','Cache-Control':'private, no-store'})

    @app.get('/api/exams/questions/csv-prompt')
    def csv_prompt():
        actor=eagle._assignment_actor(request)
        if not actor or actor.get('role')!='teacher' or actor.get('is_coteacher'):return jsonify(ok=False,error='Teacher access required'),403
        response=jsonify(ok=True,prompt=instruction_prompt())
        response.headers['Cache-Control']='private, no-store'
        return response

    @app.post('/api/exams/questions/import-csv')
    def import_csv():
        actor=eagle._assignment_actor(request)
        data=request.get_json(silent=True)
        if not actor or actor.get('role')!='teacher' or actor.get('is_coteacher'):return jsonify(ok=False,error='Teacher access required'),403
        if not isinstance(data,dict):return jsonify(ok=False,error='Provide CSV and classId'),400
        def allowed():
            cls=eagle._find_class_by_id(data.get('classId'))
            return cls and str(cls.get('teacher_email','')).lower()==actor['email'].lower()
        if not allowed():return jsonify(ok=False,error='Class owner required'),403
        try:questions=parse(data.get('csv'),eagle)
        except (ValueError,UnicodeError) as exc:return jsonify(ok=False,error=str(exc)),400
        if not allowed():return jsonify(ok=False,error='Class access changed'),403
        return jsonify(ok=True,questions=questions)
