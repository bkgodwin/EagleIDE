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
MAX_QUESTION_RESULTS = 30000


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
    """Normalize harmless format variations before validating the shared vocabulary."""
    if not isinstance(value, dict):
        raise ValueError('The AI did not return a coverage object.')
    if set(value) in ({'question'}, {'result'}) and isinstance(next(iter(value.values())), dict):
        value = next(iter(value.values()))
    tags = value.get('coverage')
    if tags is None and ('skills' in value or 'topics' in value):
        skills, topics = value.get('skills', []), value.get('topics', [])
        if not isinstance(skills, list) or not isinstance(topics, list):
            raise ValueError('The AI returned invalid coverage tags.')
        tags = skills + topics
    if isinstance(tags, str):
        tags = [tags]
    if not isinstance(tags, list) or len(tags) > 64:
        raise ValueError('Each question needs 1–8 valid coverage labels.')
    result = []
    for raw in tags:
        if isinstance(raw, dict) and set(raw) in ({'name'}, {'label'}):
            raw = next(iter(raw.values()))
        if not isinstance(raw, str):
            raise ValueError('Coverage labels must be short text strings.')
        tag = ' '.join(raw.split())
        if not tag:
            continue
        if len(tag) > 80:
            raise ValueError('Each coverage label must be at most 80 characters.')
        canonical = names.get(tag.casefold(), tag)
        if canonical.casefold() not in {item.casefold() for item in result}:
            result.append(canonical)
    if not 1 <= len(result) <= 8:
        raise ValueError('Each question needs 1–8 distinct, nonempty coverage labels.')
    if len(set(names) | {tag.casefold() for tag in result}) > 160:
        raise ValueError('Reuse the existing vocabulary; coverage supports 160 distinct labels.')
    names.update({tag.casefold(): tag for tag in result})
    return result


def normalized_entries(coverage):
    """Merge legacy skill/topic tags across questions without changing saved data."""
    names = {}
    entries = []
    for original in coverage.get('items', []):
        item = dict(original)
        tags = original.get('coverage')
        if tags is None:
            tags = (original.get('skills') or []) + (original.get('topics') or [])
        unified = []
        for raw in tags:
            if not isinstance(raw, str) or not raw.strip():
                continue
            name = ' '.join(raw.split())
            canonical = names.setdefault(name.casefold(), name)
            if canonical not in unified:
                unified.append(canonical)
        item['coverage'] = unified
        item.pop('skills', None)
        item.pop('topics', None)
        entries.append(item)
    return entries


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


def analysis(assignment, students, report, *, include_questions=True):
    coverage = assignment.get('examCoverage') or {}
    stale = bool(coverage) and coverage.get('signature') != signature(assignment)
    entries = normalized_entries(coverage)
    if not coverage:
        entries = [{**item, 'coverage': []} for item in pool(assignment)]
    lookup = {(x['id'], x['fingerprint']): x for x in entries}
    catalog = sorted({tag for x in entries for tag in x['coverage']}, key=str.casefold)
    count = max(1, len(entries))
    breakdown = [{'name': tag, 'questions': sum(tag in x['coverage'] for x in entries), 'coveragePercent': round(100 * sum(tag in x['coverage'] for x in entries) / count, 1)} for tag in catalog]
    selected = [r for r in report['rows'] if r['selected']]
    if len(selected) > 2000:
        raise ValueError('Select at most 2,000 students for detailed analysis.')
    selected_ids = {r['attemptId'] for r in selected if r['attemptId']}
    by_id = {a.get('id'): (s, a) for s in students for a in s.get('attempts', []) if a.get('id') in selected_ids}
    question_stats, results = {}, []
    question_ids = dict.fromkeys(item['id'] for item in entries)
    numbers = {question_id: i for i, question_id in enumerate(question_ids, 1)}
    versions = {}
    question_result_count = 0
    class_evidence = {tag: [] for tag in catalog}
    for row in selected:
        source = by_id.get(row['attemptId'])
        student, attempt = source if source else ({}, {})
        complete = attempt.get('status') in {'submitted', 'closed'}
        eligible = complete and student.get('enrolled') and not attempt.get('gradingExcluded')
        answers = {r.get('questionId'): r for r in attempt.get('responses', [])} if complete else {}
        evidence = {tag: [] for tag in catalog}
        tested, question_results = set(), []
        unknown = False
        attempt_questions = (attempt.get('quiz') or {}).get('questions', []) if entries or include_questions else []
        for q in attempt_questions:
            if q.get('type') in DISPLAY:
                continue
            item = lookup.get((q.get('id'), fingerprint(q)))
            voided = q.get('id') in attempt.get('voidedQuestions', [])
            if not item and not voided:
                unknown = True
            r = answers.get(q['id'], {})
            points, score = q.get('points'), r.get('pointsEarned')
            valid = (complete and not voided and not (q.get('type') in MANUAL and r.get('manualScore') is None)
                     and type(points) in (int, float) and type(score) in (int, float)
                     and math.isfinite(points) and math.isfinite(score) and points > 0 and 0 <= score <= points)
            state = 'voided' if voided else 'scored' if valid else 'pending'
            if include_questions:
                question_result_count += 1
                if question_result_count > MAX_QUESTION_RESULTS:
                    raise ValueError('Select a smaller group for the detailed PDF (at most 30,000 question results).')
                question_results.append({'id': q.get('id', ''), 'question': str(q.get('question', ''))[:1000], 'score': score if valid else None,
                                         'maximum': points if type(points) in (int, float) and math.isfinite(points) and points > 0 else None,
                                         'status': state})
            if not item or voided:
                continue
            tested.update(item['coverage'])
            key = (item['id'], item['fingerprint'])
            if eligible:
                stat = question_stats.setdefault(key, {'id': item['id'], 'question': item['question'], 'coverage': item['coverage'], 'tested': 0, 'graded': 0, 'scores': []})
                stat['tested'] += 1
            if not valid:
                continue
            fraction = score / points
            if eligible:
                stat['graded'] += 1
                stat['scores'].append(100 * fraction)
            for tag in item['coverage']:
                evidence[tag].append((fraction, item.get('difficulty', 5)))
        person = {'name': row['name'], 'attempt': row['attempt'], 'status': row['status'], 'score': row['score'],
                  'maximum': row['maximum'], 'rawPercent': row['rawPercent'], 'percent': row['percent'],
                  'recordedPercent': row.get('recordedPercent'), 'gradingPending': row['gradingPending'], 'gradingExcluded': row.get('gradingExcluded', False),
                  'reportReleasedAt': row.get('reportReleasedAt'), 'enrolled': row['enrolled'], 'studentKey': row['studentKey']}
        if not report['anonymous']:
            person['attemptId'] = row['attemptId']
        if include_questions:
            person['questionResults'] = question_results
        person['coverage'] = [{'name': tag, 'percent': weighted(evidence[tag]), 'scored': len(evidence[tag]),
                               'status': 'scored' if evidence[tag] else 'pending' if tag in tested else 'unknown' if unknown else 'untested'} for tag in catalog]
        if eligible:
            for tag in catalog:
                value = weighted(evidence[tag])
                if value is not None:
                    class_evidence[tag].append(value)
        results.append(person)
    questions = []
    for item in entries:
        stat = question_stats.get((item['id'], item['fingerprint']), {'id': item['id'], 'question': item['question'], 'coverage': item['coverage'], 'tested': 0, 'graded': 0, 'scores': []})
        stat = dict(stat); scores = stat.pop('scores')
        stat['meanPercent'] = round(statistics.fmean(scores), 1) if scores else None
        version = versions[item['id']] = versions.get(item['id'], 0) + 1
        stat.update(number=numbers[item['id']], version=version)
        questions.append(stat)
    for item in breakdown:
        values = class_evidence[item['name']]
        item['meanPercent'] = round(statistics.fmean(values), 1) if values else None
        item['students'] = len(values)
    return {'prepared': bool(coverage), 'stale': stale, 'preparedAt': coverage.get('preparedAt'), 'questions': questions, 'breakdown': breakdown, 'students': results, 'narrative': assignment.get('examAnalysisReport') or None, 'method': 'Coverage is the percentage of question versions tagged. Scores use saved question credit, with harder successes weighted more and harder misses less. Class values average student results; untested and ungraded items are excluded. The selected attempt is used; average-grade policies use their latest eligible attempt for this analysis.'}
