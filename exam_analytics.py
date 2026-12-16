"""Private, question-level exam coverage and score evidence."""
from __future__ import annotations

import hashlib
import json
import math
import statistics
import time

DISPLAY = {'text_box', 'image', 'video', 'diagram'}
MANUAL = {'written', 'written_code', 'coding_response', 'image_upload', 'diagram_response'}
MAX_ITEMS = 150


def fingerprint(q):
    # Ignore administrative metadata and selection order, but invalidate after task edits.
    fields = ('type', 'question', 'codeSnippet', 'starterCode', 'codeLanguage', 'options', 'steps', 'acceptedAnswers', 'correctAnswer', 'correctAnswers', 'solutionExplanation')
    return hashlib.sha256(json.dumps({k: q[k] for k in fields if k in q}, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def pool(assignment):
    result = []
    for q in (assignment.get('quiz') or {}).get('questions', []):
        if q.get('type') in DISPLAY:
            continue
        for version in [q, *q.get('versions', [])]:
            result.append({'id': q['id'], 'fingerprint': fingerprint(version), 'question': str(version.get('question', ''))[:1000], 'type': version.get('type', ''), 'difficulty': q.get('difficulty', 5), 'context': {k: version[k] for k in ('question', 'type', 'codeSnippet', 'starterCode', 'options', 'steps', 'solutionExplanation', 'acceptedAnswers', 'correctAnswer', 'correctAnswers') if k in version}})
    return result


def signature(assignment):
    return hashlib.sha256(json.dumps([assignment.get('name'), assignment.get('examTopics'), [(q['id'], q['fingerprint'], q['difficulty']) for q in pool(assignment)]], ensure_ascii=False).encode()).hexdigest()


def parse_tags(value, names):
    if not isinstance(value, dict):
        raise ValueError('The AI did not return a coverage object.')
    output = {}
    for field in ('skills', 'topics'):
        tags = value.get(field)
        if not isinstance(tags, list) or len(tags) > 8 or any(not isinstance(t, str) or not t.strip() or len(t.strip()) > 80 for t in tags):
            raise ValueError('The AI returned invalid coverage tags.')
        result = []
        for raw in tags:
            tag = ' '.join(raw.split())
            if tag.casefold() not in names[field] and len(names[field]) >= 160:
                raise ValueError('Coverage contains too many distinct labels.')
            canonical = names[field].setdefault(tag.casefold(), tag)
            if canonical not in result:
                result.append(canonical)
        output[field] = result
    if not output['skills'] and not output['topics']:
        raise ValueError('Each question needs at least one skill or topic.')
    return output


def weighted(evidence):
    """Hard successes count more; hard misses count less. Neutral difficulty 5 has weight 1."""
    numerator = denominator = 0.0
    for fraction, difficulty in evidence:
        d = min(10, max(1, difficulty if type(difficulty) is int else 5))
        success_weight = 1 + (d - 5) * .1
        failure_weight = 1 - (d - 5) * .1
        numerator += fraction * success_weight
        denominator += fraction * success_weight + (1 - fraction) * failure_weight
    return round(100 * numerator / denominator, 1) if denominator else None


def analysis(assignment, students, report):
    coverage = assignment.get('examCoverage') or {}
    stale = bool(coverage) and coverage.get('signature') != signature(assignment)
    entries = coverage.get('items', [])
    lookup = {(x['id'], x['fingerprint']): x for x in entries}
    catalog = {field: sorted({tag for x in entries for tag in x.get(field, [])}, key=str.casefold) for field in ('skills', 'topics')}
    count = max(1, len(entries))
    breakdown = {field: [{'name': tag, 'questions': sum(tag in x.get(field, []) for x in entries), 'coveragePercent': round(100 * sum(tag in x.get(field, []) for x in entries) / count, 1)} for tag in catalog[field]] for field in catalog}
    selected = {r['attemptId']: r for r in report['rows'] if r['selected'] and r['attemptId']}
    if entries and len(selected) > 2000:
        raise ValueError('Select at most 2,000 students for detailed analysis.')
    by_id = {a.get('id'): (s, a) for s in students for a in s.get('attempts', []) if a.get('id') in selected}
    question_stats = {}
    results = []
    class_evidence = {field: {tag: [] for tag in catalog[field]} for field in catalog}
    for aid, row in selected.items():
        if aid not in by_id:
            continue
        student, attempt = by_id[aid]
        if not student.get('enrolled') or attempt.get('status') not in {'submitted', 'closed'} or attempt.get('gradingExcluded'):
            continue
        answers = {r.get('questionId'): r for r in attempt.get('responses', [])}
        evidence = {field: {tag: [] for tag in catalog[field]} for field in catalog}
        tested = {field: set() for field in catalog}
        unknown = False
        for q in (attempt.get('quiz') or {}).get('questions', []):
            if q.get('type') in DISPLAY or q.get('id') in attempt.get('voidedQuestions', []):
                continue
            item = lookup.get((q.get('id'), fingerprint(q)))
            if not item:
                unknown = True
                continue
            key = (item['id'], item['fingerprint'])
            stat = question_stats.setdefault(key, {'id': item['id'], 'question': item['question'], 'skills': item['skills'], 'topics': item['topics'], 'tested': 0, 'graded': 0, 'scores': []})
            stat['tested'] += 1
            for field in catalog:
                tested[field].update(item[field])
            r = answers.get(q['id'], {})
            points = q.get('points')
            score = r.get('pointsEarned')
            if q.get('type') in MANUAL and r.get('manualScore') is None:
                continue
            if type(points) not in (int, float) or type(score) not in (int, float) or not math.isfinite(points) or not math.isfinite(score) or points <= 0 or score < 0 or score > points:
                continue
            fraction = score / points
            stat['graded'] += 1
            stat['scores'].append(100 * fraction)
            for field in catalog:
                for tag in item[field]:
                    evidence[field][tag].append((fraction, item.get('difficulty', 5)))
        person = {'name': row['name'], 'attempt': row['attempt']}
        for field in catalog:
            person[field] = [{'name': tag, 'percent': weighted(evidence[field][tag]), 'scored': len(evidence[field][tag]), 'status': 'scored' if evidence[field][tag] else 'pending' if tag in tested[field] else 'unknown' if unknown else 'untested'} for tag in catalog[field]]
            for tag in catalog[field]:
                # Equal student contribution to class averages.
                value = weighted(evidence[field][tag])
                if value is not None:
                    class_evidence[field][tag].append(value)
        results.append(person)
    questions = []
    for item in entries:
        stat = question_stats.get((item['id'], item['fingerprint']), {'id': item['id'], 'question': item['question'], 'skills': item['skills'], 'topics': item['topics'], 'tested': 0, 'graded': 0, 'scores': []})
        stat = dict(stat); scores = stat.pop('scores')
        stat['meanPercent'] = round(statistics.fmean(scores), 1) if scores else None
        questions.append(stat)
    for field in catalog:
        for item in breakdown[field]:
            values = class_evidence[field][item['name']]
            item['meanPercent'] = round(statistics.fmean(values), 1) if values else None
            item['students'] = len(values)
    return {'prepared': bool(coverage), 'stale': stale, 'preparedAt': coverage.get('preparedAt'), 'questions': questions, 'breakdown': breakdown, 'students': results, 'narrative': assignment.get('examAnalysisReport') or None, 'method': 'Coverage is the percentage of question versions tagged. Scores use saved question credit, with harder successes weighted more and harder misses less. Class values average student results; untested and ungraded skills are excluded. The selected attempt is used; average-grade policies use their latest eligible attempt for this analysis.'}
