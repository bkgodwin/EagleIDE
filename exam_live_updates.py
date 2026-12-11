"""Publish corrections to selected attempts while retaining original evidence."""
import copy
import json
import exam_records
import exam_system


def definitions(base):
    result=[]
    for version in [base,*base.get('versions',[])]:
        q=copy.deepcopy(version);q['id']=base['id']
        for key in ('sectionId','topic','difficulty'):
            if key in base:q[key]=base[key]
        for key in ('versions','required','archiveId','archiveClasses','archiveTags'):q.pop(key,None)
        result.append(q)
    return result


def validate(before, after):
    if not isinstance(after,dict) or not isinstance(after.get('questions'),list) or any(not isinstance(q,dict) or not isinstance(q.get('versions',[]),list) for q in after['questions']):raise ValueError('Provide a valid question pool')
    old=before.get('questions',[]);new=after.get('questions',[])
    if [q['id'] for q in old]!=[q['id'] for q in new]:raise ValueError('After attempts start, edit existing questions; copy the exam to add, remove or reorder questions.')
    for a,b in zip(old,new):
        left,right=definitions(a),definitions(b)
        if len(left)!=len(right):raise ValueError('Keep the existing version count when correcting a live exam.')
        for first,last in zip(left,right):
            if first.get('type')!=last.get('type') or first.get('codeLanguage','python')!=last.get('codeLanguage','python') or bool(first.get('multiSelect'))!=bool(last.get('multiSelect')) or len(first.get('options',[]))!=len(last.get('options',[])) or len(first.get('steps',[]))!=len(last.get('steps',[])):
                raise ValueError('Keep the response format, language and option/checklist count when correcting a live question. Wording, answers, code and points can be edited.')


def apply(eagle, assignment, before):
    import lab_exams
    after=assignment['quiz'];validate(before,after)
    changes={}
    for old,new in zip(before['questions'],after['questions']):
        for a,b in zip(definitions(old),definitions(new)):
            if a!=b:changes[(a['id'],json.dumps(a,sort_keys=True))]=b
    if not changes:return
    assignment['_liveContentChanged']=True
    store=exam_records.store(eagle.ASSIGNMENTS_DIR);affected=[]
    for email,state in (assignment.get('examStudents') or {}).items():
        for attempt in state.get('attempts',[]):
            old_quiz=attempt['quiz'];quiz=copy.deepcopy(old_quiz);changed=[]
            for index,q in enumerate(quiz['questions']):
                replacement=changes.get((q['id'],json.dumps(q,sort_keys=True)))
                if replacement is not None:quiz['questions'][index]=copy.deepcopy(replacement);changed.append(q['id'])
            if not changed:continue
            original_ref=store.write(old_quiz)
            attempt.setdefault('originalQuizRef',original_ref)
            if isinstance(attempt,exam_records.Record):attempt.refs.pop('quiz',None)
            attempt['quiz']=quiz;quiz['totalPoints']=sum(q.get('points',0) for q in quiz['questions'])
            attempt['totalPoints']=quiz['totalPoints'];attempt['contentRevision']=attempt.get('contentRevision',0)+1
            if attempt.get('status') in {'submitted','closed'}:
                responses=copy.deepcopy(attempt.get('responses',[]));old_responses=store.write(responses)
                attempt.setdefault('originalResponsesRef',old_responses)
                questions={q['id']:q for q in quiz['questions']}
                for response in responses:
                    if response['questionId'] not in changed:continue
                    q=questions[response['questionId']]
                    response.update(pointsEarned=lab_exams.auto_score(q,response.get('answer')),manualScore=None,rubricScores=None,teacherComment='',gradingSource='question_correction')
                attempt['responses']=responses
                exam_system.recalculate(attempt);exam_system.apply_corrections(assignment,attempt);exam_system.sync_submission(assignment,attempt)
            affected.append({'attemptId':attempt['id'],'questionIds':changed,'previousQuizRef':original_ref})
    exam_system.audit(eagle,assignment,'question_edit',{'changes':[{'before':json.loads(key[1]),'after':value} for key,value in changes.items()],'attempts':affected})
