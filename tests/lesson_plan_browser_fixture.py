"""Run an isolated EagleIDE copy for opt-in agenda browser checks; all data is temporary."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import types
from datetime import date, datetime, timedelta, timezone

from cryptography.fernet import Fernet


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mock-ai', action='store_true', help='Use a local fake Ollama HTTP endpoint for AI browser checks')
    parser.add_argument('--mock-openrouter', action='store_true', help='Stub OpenRouter transport with synthetic models/proposals; never send external AI requests')
    parser.add_argument('--lab', action='store_true', help='Seed isolated Eagle Lab rules and a report; mock status probes')
    parser.add_argument('--public-access', action='store_true')
    parser.add_argument('--multi-class', action='store_true', help='Enroll the synthetic student in both teacher classes')
    parser.add_argument('--server-backups', action='store_true', help='Start the private-data backup worker and public standby listener')
    parser.add_argument('--backup-link-log', action='store_true', help='Seed 384 inert-link backup cases across 128 synthetic account folders')
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(repo))
    with tempfile.TemporaryDirectory(prefix='eagle-agenda-browser-') as temporary:
        root = Path(temporary)
        shutil.copytree(repo / 'static', root / 'static')
        for pattern in ('*.py', '*.csv', '*.html', 'js_worker.js'):
            for source in repo.glob(pattern):
                shutil.copy2(source, root / source.name)
        for key, folder in [('EAGLEIDE_TOOL_DATA_DIR', 'tools'), ('EAGLEIDE_NETWORK_DATA_DIR', 'network'),
                            ('EAGLEIDE_WIKI_DATA_DIR', 'wiki'), ('EAGLEIDE_WIKI_BACKUP_DIR', 'wiki_backups' if args.server_backups else 'backups'),
                            ('EAGLEIDE_LESSON_PLAN_DATA_DIR', 'plans'), ('EAGLEIDE_BACKGROUND_ASSETS_DIR', 'backgrounds'),
                            ('EAGLEIDE_ASSIGNMENT_SUBMISSIONS_DIR', 'submissions'), ('EAGLEIDE_CLEANUP_DATA_DIR', 'cleanup')]:
            os.environ[key] = str(root / folder)
        from config import DEFAULT_CONFIG
        key = Fernet.generate_key()
        (root / '.admin_key').write_bytes(key)
        config = {**DEFAULT_CONFIG, 'admin_email': 'admin@example.test',
                  'admin_password_encrypted': Fernet(key).encrypt(b'fixture-only-password').decode()}
        if args.public_access: config['infra_sim_enabled'] = True
        (root / 'config.txt').write_text(json.dumps(config), encoding='utf-8')
        eagle = types.ModuleType('app')
        eagle.__file__ = str(root / 'app.py')
        sys.modules['app'] = eagle
        exec(compile((root / 'app.py').read_text(encoding='utf-8'), str(root / 'app.py'), 'exec'), eagle.__dict__)
        eagle.app.static_folder = str(repo / 'static')
        eagle._assignment_ai_recovery_checked = True
        teacher = {'email': 'teacher@example.test', 'name': 'Alex Rivera', 'role': 'teacher', 'enabled': True}
        student = {'email': 'student@example.test', 'name': 'Jamie Lee', 'role': 'student', 'enabled': True,
                   'class_id': 'agenda-class', 'class_ids': ['agenda-class']}
        users = [teacher, student]
        if args.public_access:
            classless = {'email':'visitor@example.test','name':'Classless visitor','role':'student','enabled':True,'class_ids':[]}
            users.append(classless)
            eagle._student_tokens['agenda-classless'] = classless
        eagle._save_users({'users': users})
        eagle._save_classes({'classes': [{'id': 'agenda-class', 'name': 'Computer Science · Period 2',
            'teacher_email': teacher['email'], 'students': [student['email']], 'join_code': 'AGENDA',
            'settings': {'assignment_submission_window': {'timeZone': 'America/Chicago'}},
            'accommodations': {student['email']: {'extendedWeekdays': 1}}},
            {'id':'agenda-section','name':'Computer Science · Period 3','teacher_email':teacher['email'],'students':[],'settings':{}},
            {'id':'other-class','name':'Unrelated private class','teacher_email':'other@example.test','students':[],'settings':{}}]})
        eagle._teacher_tokens['agenda-teacher'] = teacher
        eagle._student_tokens['agenda-student'] = student
        if args.multi_class:
            student['class_ids'] = ['agenda-class', 'agenda-section']
            eagle._save_users({'users': users})
            classrooms = eagle._load_classes()
            classrooms['classes'][1]['students'].append(student['email'])
            eagle._save_classes(classrooms)
        eagle._admin_tokens.add('agenda-admin')
        if args.mock_openrouter:
            import openrouter_ai
            class RouterResponse:
                headers={}
                def __init__(self,data,status=200):self.data=data;self.status_code=status
                def iter_content(self,chunk_size=16384):yield json.dumps(self.data).encode()
                def close(self):pass
            model_names=('default','grading','notebook','explain','chat','questions')
            models=[{'id':'fixture/'+name,'name':'Fixture '+name,'context_length':65536,
                     'supported_parameters':['structured_outputs','response_format','reasoning'],
                     'architecture':{'output_modalities':['text']},'pricing':{'prompt':'0.000001','completion':'0.000002'}} for name in model_names]
            original_get,original_post=eagle.requests.get,eagle.requests.post
            def router_get(url,**kwargs):
                if url.startswith(openrouter_ai.BASE):
                    if not kwargs.get('headers',{}).get('Authorization','').startswith('Bearer fixture-'):
                        return RouterResponse({'error':{'message':'Synthetic invalid key'}},401)
                    return RouterResponse({'data':models} if url.endswith('/models/user') else {'data':{'is_free_tier':False}})
                return original_get(url,**kwargs)
            def router_post(url,**kwargs):
                if not url.startswith(openrouter_ai.BASE):return original_post(url,**kwargs)
                body=kwargs['json'];prompt=body['messages'][-1]['content'];text='OpenRouter browser fixture response.'
                if 'Author ONE concise' in prompt:
                    context=json.loads(prompt.split('\n',1)[1]);kind=context['format']
                    if context.get('revisionFeedback')=='simulate provider failure':return RouterResponse({'error':{'message':'Private provider body'}},402)
                    if context.get('revisionFeedback')=='simulate invalid question':return RouterResponse({'choices':[{'message':{'content':'<img src=x onerror="window.rawExecuted=true"> Synthetic invalid final output'},'finish_reason':'stop'}]})
                    remix=bool(context.get('sourceQuestion') or context.get('remixConstraints'))
                    code='print(6 * 8)' if remix else 'print(6 * 7)'
                    proposal={'question':'Revised: What is the result?' if context.get('revisionFeedback') else 'Alternate: What is the changed result?' if remix else 'What is the result?',
                        'points':5,'options':['48' if remix else '42','24'],'correctAnswer':0,'correctAnswers':[], 'multiSelect':False,
                        'acceptedAnswers':['48' if remix else '42'],'steps':['Check the changed result.' if remix else 'Check the result.'],
                        'codeSnippet':code if context.get('includeCode') and kind!='coding_response' else '',
                        'starterCode':code if context.get('includeCode') and kind=='coding_response' else '',
                        'remixAnswers':{'original':'42','alternate':'48'},'answerGuide':'The expected result is '+('48.' if remix else '42.'),'codeLanguage':'python','responseLength':'long'}
                    if context.get('quickRemix'):proposal['question']='Remixed batch: What is the result?'
                    if remix:
                        original=context.get('sourceQuestion') or context['remixConstraints']['originalTask']
                        proposal['taskChanges']=[{'field':'question','before':original['question'],'after':proposal['question']}]
                        if original.get('codeSnippet'):proposal['taskChanges'].append({'field':'codeSnippet','before':original['codeSnippet'],'after':code})
                        if context.get('description')=='simulate unchanged remix' and not context.get('previousValidationFailure'):
                            proposal['taskChanges'][0]['after']=original['question']
                    if context.get('mode')=='bulk':
                        rows=[{**proposal,'question':f'Batch question {i+1}: What is {i+6} times 7?','options':[str((i+6)*7),'24','100'],'answerGuide':f'The expected result is {(i+6)*7}.'} for i in range(context['count'])]
                        if context.get('description')=='simulate long batch':
                            for row in rows:row['question']+=' '+' '.join(['detail']*25)
                        if len(rows)>2:rows[2]['correctAnswer']=99
                        text=json.dumps({'questions':rows})
                    else:text=json.dumps(proposal)
                return RouterResponse({'choices':[{'message':{'content':text},'finish_reason':'stop'}]})
            eagle.requests.get,eagle.requests.post=router_get,router_post
        if args.mock_ai:
            manager = {'email': 'ai-manager@example.test', 'name': 'AI Fixture Manager', 'role': 'wiki_manager', 'enabled': True}
            coteacher = {**student, 'email': 'ai-coteacher@example.test', 'name': 'AI Fixture CoTeacher'}
            users = eagle._load_users(); users['users'].extend([manager, coteacher]); eagle._save_users(users)
            classes = eagle._load_classes()
            classes['classes'][0]['students'].append(coteacher['email'])
            classes['classes'][0]['coteachers'] = [coteacher['email']]
            eagle._save_classes(classes)
            eagle._wiki_manager_tokens['agenda-ai-manager'] = manager
            eagle._student_tokens['agenda-ai-coteacher'] = coteacher

            @eagle.app.post('/fixture-ollama/api/generate')
            def mock_ollama_generate():
                # Exercise the real AI dispatcher/HTTP protocol, without a model
                # installation or sending fixture prompts to any external service.
                from flask import request
                prompt=(request.get_json(silent=True) or {}).get('prompt','')
                text='AI browser fixture response.'
                if prompt.startswith('Evaluate this Python challenge submission.'):
                    context = json.loads(prompt.split('\nCONTEXT:\n', 1)[1])
                    relevant = 'Hello, World!' in context['code']
                    rating = {'rating': 4 if relevant else 0, 'evidence': "print('Hello, World!')" if relevant else ''}
                    text = json.dumps({'relevant': relevant, 'summary': 'Correct output.' if relevant else 'This code is unrelated to the challenge.',
                        'requirements': [rating for _ in context['requirements']], 'correctness': rating, 'quality': rating,
                        'improvements': ['Check output capitalization.', 'Test for extra output lines.', 'Keep the output expression readable.']})
                if prompt.startswith('Identify what this question assesses'):
                    text=json.dumps({'coverage':['Reasoning', 'Foundations']})
                if 'teacher-facing exam analysis' in prompt.split('\n', 1)[0]:
                    text='# Class performance\n\n**Strong** reasoning.\n\n- Practice foundations.\n\n<script>window.examReportInjected=true</script>'
                if prompt.startswith('Grade each exam response against its question'):
                    context=json.loads(prompt.split('\n',1)[1])
                    text=json.dumps({'scores':[{'questionId':q['questionId'],'score':q['maximum']/2} for q in context]})
                return eagle.app.response_class(json.dumps({'response': text, 'done': True}) + '\n',
                                                mimetype='application/x-ndjson')
        student_root = eagle._get_user_dir(student['email'])
        student_root.mkdir(parents=True, exist_ok=True)
        (student_root / 'preview.html').write_text('<h1>Preview fixture</h1>', encoding='utf-8')
        (student_root / 'attack.htm').write_text('<script>document.documentElement.setAttribute("data-student-script", "executed")</script><p>Inert fixture</p>', encoding='utf-8')
        (student_root / 'attack.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"><script>document.documentElement.setAttribute("data-student-script", "executed")</script><text y="20">Inert fixture</text></svg>', encoding='utf-8')
        private = student_root / '.eagleide'
        private.mkdir(exist_ok=True)
        (private / 'private.json').write_text('{"fixture":true}', encoding='utf-8')
        teacher_root = eagle._get_user_dir(teacher['email'])
        teacher_root.mkdir(parents=True, exist_ok=True)
        (teacher_root / 'loops.py').write_text('for number in range(5):\n    print(number)\n', encoding='utf-8')
        page = eagle._wiki_store.create_page('Python loops', '# Loop patterns\n\nUse loops to repeat work.\n\n## For loops\n\nIterate with range.\n\n## While loops\n\nRepeat while a condition holds.', status='published')
        eagle._wiki_store.set_class_feature('agenda-class', page['id'], teacher['email'])
        from lesson_plan_store import normalize_week_start
        week = normalize_week_start()
        with eagle.app.test_client() as client:
            assignment = client.post('/api/assignments/create', headers={'X-Teacher-Token': 'agenda-teacher'},
                json={'classId': 'agenda-class', 'name': 'Loop lab', 'task': 'Print the numbers 1 through 5.',
                      'maxScore': 10}).json['assignment']
            assignment.update(fileControl=True, fileControlExtension='.py')
            eagle._save_assignment(assignment)
            due = datetime.combine(date.fromisoformat(week), datetime.min.time(), tzinfo=timezone.utc) + timedelta(days=2, hours=20)
            client.post('/api/assignments/update', headers={'X-Teacher-Token': 'agenda-teacher'},
                json={'assignmentId': assignment['id'], 'active': True, 'dueAt': due.isoformat()})
        if args.lab:
            second_student = {**student, 'email': 'second@example.test', 'name': 'Taylor Morgan'}
            users = eagle._load_users()
            users['users'].append(second_student)
            eagle._save_users(users)
            classes = eagle._load_classes()
            classes['classes'][0]['students'].append(second_student['email'])
            eagle._save_classes(classes)
            eagle._student_tokens['agenda-second-student'] = second_student
            import eagle_lab_features
            eagle_lab_features._probe = lambda _: {'status':'up', 'status_reason':'Fixture node is ready.'}
            eagle._update_config({'eagle_lab_enabled': True})
            lab = eagle.app.extensions['eagle_lab_store']
            for index in range(1, 4):
                lab.save_server({'hostname':f'Self hosting {index:02d}', 'ip':f'10.40.0.{index}', 'password':'fixture-only', 'notes':'Use your assigned container. Record its IP address in your report.'})
            lab.set_class_rule('agenda-class', {'enabled':True, 'server_ids':[s['id'] for s in lab.list_servers()]})
            with eagle.app.test_client() as client:
                response = client.post('/api/assignments/create', headers={'X-Teacher-Token':'agenda-teacher'}, json={
                    'classId':'agenda-class','name':'Your first self hosted service','assignmentType':'lab_report',
                    'task':'Explore your assigned Linux guest. Use {hostname} to check the machine name.',
                    'allowSubmissionAnyTime':True, 'quiz':{'questions':[
                        {'id':'notes','type':'written','question':'Record the output of {ip -br addr} and explain which address belongs to your guest.','points':5},
                        {'id':'port','type':'fill_blank','question':'Which port did you use for your website?','acceptedAnswers':['8000'],'points':2},
                        {'id':'steps','type':'procedure','question':'Bring your website online.','steps':['Create your project directory.','Start your web server.','Test it from another classroom computer.'],'points':3}
                    ]}})
                report = response.json['assignment']
                client.post('/api/assignments/update', headers={'X-Teacher-Token':'agenda-teacher'}, json={'assignmentId':report['id'],'active':True})
        days = {day: {'markdown': f'### {title}\n\n- Warm-up: trace a loop\n- Explore a worked example\n- Try it together',
                      'wiki_links': [{'node_id': page['id'], 'anchor': ''}],
                      'assignment_ids': [assignment['id']] if index == 2 else [],
                      'color': '#ed6b6b' if index == 4 else ''}
                for index, (day, title) in enumerate(zip(('monday','tuesday','wednesday','thursday','friday'),
                    ('Start with patterns','Build a loop','Make it your own','Practice & reflect','Checkpoint')))}
        eagle.app.extensions['eagle_lesson_plan_store'].save_plan('agenda-class', week, {'days': days})
        eagle.app.extensions['eagle_lesson_plan_store'].set_plan_source('agenda-section','agenda-class')
        if os.environ.get('EAGLE_CLEANUP_BROWSER_FIXTURE') == '1':
            import time
            eagle._ensure_workspace_system_dirs(student_root)
            for name, age in [('cleanup-old.py', 40), ('cleanup-recent.py', 0)]:
                original = student_root / name
                original.write_text('print("synthetic cleanup fixture")', encoding='utf-8')
                target, _ = eagle._move_workspace_item_to_trash(student_root, original)
                metadata = eagle._load_trash_metadata(student_root)
                metadata[target.relative_to(student_root).as_posix()]['deleted_at'] = time.time() - age * 86400
                eagle._save_trash_metadata(student_root, metadata)
        from werkzeug.serving import make_server
        if args.backup_link_log:
            if not args.server_backups:
                raise ValueError('--backup-link-log requires --server-backups')
            outside = root / 'unrelated-link-target'; outside.mkdir()
            (outside / 'must-not-copy.txt').write_text('Unrelated link target content')
            for number in range(128):
                examples = eagle.USER_FILES_DIR / f'link_test_{number:03}' / 'Examples'
                examples.mkdir(parents=True)
                (examples / 'kept.py').write_text(f'print("preserved {number}")')
                for filename in ('Straße.py','STRASSE.py'):
                    with (examples / filename).open('x',encoding='utf-8') as source:
                        source.write(f'print("preserved distinct name {number}: {filename}")')
                for name, target in [('escape','../../../../'),('outside',str(outside)),('cycle','..')]:
                    link = examples / name
                    try: link.symlink_to(target, target_is_directory=True)
                    except OSError:
                        if os.name != 'nt': raise
                        import _winapi
                        _winapi.CreateJunction(str(outside), str(link))
        public_port = None
        if args.server_backups:
            import socket
            with socket.socket() as reserved:
                reserved.bind(('127.0.0.1', 0)); public_port = reserved.getsockname()[1]
            gateway = eagle.app.extensions['eagle_lab_gateway']
            private_host, private_port = eagle._server_backups.listener(gateway, '127.0.0.1', public_port)
            server = make_server(private_host, private_port, eagle.app, threaded=True)
            gateway.start(port=private_port, public_host='127.0.0.1', public_port=public_port)
            eagle._server_backups.start(gateway)
        else:
            server = make_server('127.0.0.1', 0, eagle.app, threaded=True)
        if args.mock_ai:
            eagle._update_config({'ai_ollama_url': f'http://127.0.0.1:{server.server_port}/fixture-ollama',
                                  'ai_explainer_enabled': True})
        print(json.dumps({'url': f'http://127.0.0.1:{public_port or server.server_port}', 'teacher': teacher, 'student': student,
                          'wiki_id': page['id'], 'assignment_id': assignment['id'], 'week': week}), flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()
