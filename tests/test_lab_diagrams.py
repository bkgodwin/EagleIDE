import copy
import tempfile
import types
import threading
from concurrent.futures import ThreadPoolExecutor
import unittest
from unittest.mock import patch
from pathlib import Path
from flask import Flask
from lab_diagrams import CATALOG, DiagramStore, empty, ports, size, register, validate
from lab_reports import _clean_responses


def node(kind, identity='n1', **extra):
    return dict(id=identity, kind=kind, x=100, y=100, label='Example', color='#2563eb', fontSize=16, **extra)


class DiagramTests(unittest.TestCase):
    def test_striped_cables_and_patch_labels_are_bounded_and_persisted(self):
        panel=node('patch_panel', portLabels={'1':'Office A','24':'<Lab>'})
        wire=dict(id='w', **{'from': {'x':0,'y':0}, 'to': {'x':500,'y':0}}, color='#ffffff', color2='#000000', pattern='striped', width=.5)
        document=dict(version=1,nodes=[panel],wires=[wire])
        with tempfile.TemporaryDirectory() as root:
            store=DiagramStore(Path(root))
            store.save('synthetic@example.test','a'*32,'Patch leads',document,0)
            saved=store.get('synthetic@example.test','a'*32)['document']
            self.assertEqual(saved['nodes'][0]['portLabels'],panel['portLabels'])
            self.assertEqual(saved['wires'][0]['color2'],'#000000')
            self.assertEqual(saved['wires'][0]['pattern'],'striped')
            self.assertEqual(saved['wires'][0]['width'],.5)
        for labels in ([],None,{'25':'invalid'},{'01':'invalid'},{'1':'x'*33},{'1':'two\nlines'}):
            bad=copy.deepcopy(document);bad['nodes'][0]['portLabels']=labels
            with self.subTest(labels=labels),self.assertRaises(ValueError):validate(bad)
        bad=copy.deepcopy(document);bad['nodes'][0]['kind']='server'
        with self.assertRaises(ValueError):validate(bad)
        for key,value in [('color2','url(javascript:x)'),('pattern',{}),('pattern','svg'),('width',.1)]:
            bad=copy.deepcopy(document);bad['wires'][0][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):validate(bad)

    def test_rack_patch_numbers_and_cable_color_mode_roundtrip(self):
        panel = node('patch_panel')
        ps = {p['id']: p for p in ports(panel)}
        for i in range(1, 25):
            self.assertEqual(ps[f'ETH{i}']['x'] + ps[f'REAR{i}']['x'], size(panel)[0])
            self.assertEqual(ps[f'REAR{i}']['face'], 'rear')
        wire = dict(id='wire', **{'from': {'x': 0, 'y': 0}, 'to': {'x': 500, 'y': 0}}, color='#ff6633', autoColor=False)
        document = dict(version=1, nodes=[panel], wires=[wire])
        with tempfile.TemporaryDirectory() as root:
            store = DiagramStore(Path(root))
            store.save('synthetic@example.test', 'a' * 32, 'Cables', document, 0)
            saved = store.get('synthetic@example.test', 'a' * 32)['document']
            self.assertFalse(saved['wires'][0]['autoColor'])
            self.assertEqual(saved['wires'][0]['color'], '#ff6633')
        wire['autoColor'] = True
        self.assertTrue(validate(document)['wires'][0]['autoColor'])
        for invalid in ('true', 1, None, [], {}):
            wire['autoColor'] = invalid
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validate(document)

    def test_signed_world_positions_bends_mounts_and_server_name(self):
        board=node('motherboard','board');board.update(x=-120000,y=-75000)
        cpu=node('cpu','cpu',parent='board',slot='cpu')
        wire=dict(id='wire',**{'from':{'x':-120100,'y':-75000},'to':{'x':-120100,'y':-74500}},bends=[{'x':-120200,'y':-74800}])
        saved=validate(dict(version=1,nodes=[board,cpu],wires=[wire]))
        self.assertEqual(saved['nodes'][1]['x'],-119812)
        self.assertEqual(saved['nodes'][1]['y'],-74843)
        self.assertEqual(saved['wires'][0]['bends'][0]['x'],-120200)
        wire['bends'][0]['x']=-1_000_001
        with self.assertRaises(ValueError):validate(dict(version=1,nodes=[board,cpu],wires=[wire]))
        board.update(x=1_000_000,y=1_000_000)
        with self.assertRaisesRegex(ValueError,'Mounted equipment'):validate(dict(version=1,nodes=[board,cpu],wires=[]))
        for original in ('PowerEdge-style server (2U)','Rack server','Rack server (2U)','Teacher server'):
            server=node('server');server['label']=original
            label=validate(dict(version=1,nodes=[server],wires=[]))['nodes'][0]['label']
            self.assertEqual(label,'Teacher server' if original=='Teacher server' else 'Server')

    def test_faces_fences_label_transforms_and_redundant_power_roundtrip(self):
        source=node('server',view='front')
        saved=validate(dict(version=1,nodes=[source],wires=[]))['nodes'][0]
        self.assertEqual(saved['view'],'front')
        self.assertTrue(any(p['id']=='POWER2' and p['face']=='rear' for p in ports(saved)))
        source['view']='side'
        with self.assertRaises(ValueError):validate(dict(version=1,nodes=[source],wires=[]))
        fence=node('fence',fenceWidth=700,fenceHeight=420)
        label=node('text','label');label.update(fontSize=72,labelRotation=-30,labelOffsetX=120,labelOffsetY=55)
        doc=validate(dict(version=1,nodes=[fence,label],wires=[]))
        self.assertEqual(size(doc['nodes'][0]),(700,420))
        self.assertEqual(doc['nodes'][1]['labelRotation'],-30)
        wire=dict(id='wire',**{'from':{'x':100,'y':100},'to':{'x':500,'y':100}},label='Cable',fontSize=24,labelRotation=45,labelOffsetX=50)
        saved=validate(dict(version=1,nodes=[],wires=[wire]))['wires'][0]
        self.assertEqual(saved['labelRotation'],45)
        wire['fontSize']=97
        with self.assertRaises(ValueError):validate(dict(version=1,nodes=[],wires=[wire]))
        for key,value in [('labelRotation',181),('labelOffsetX',2001),('fontSize',97)]:
            bad=copy.deepcopy(label);bad[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):validate(dict(version=1,nodes=[bad],wires=[]))

    def test_blueprint_presets_keep_dynamic_pins_and_current_catalog_geometry(self):
        for kind, spec in CATALOG.items():
            with self.subTest(kind=kind):
                source=node(kind)
                if kind=='rack':source['rackUnits']=16
                saved=validate(dict(version=1,nodes=[source],wires=[]))['nodes'][0]
                self.assertEqual(size(saved)[0],spec['w'])
                if spec.get('shape')=='blueprint':
                    self.assertEqual(saved['inputs'],spec['inputs'])
                    self.assertEqual(saved['outputs'],spec['outputs'])
                    for port in ports(saved):self.assertIn(port['x'],(0,spec['w']))
        a=node('ue_move','a',inputs=['Execute','Target','World Direction'],outputs=['Then'])
        b=node('ue_jump','b',inputs=['Execute','Target'],outputs=['Then'])
        wire=dict(id='w',**{'from':{'node':'a','port':'out0'},'to':{'node':'b','port':'in0'}})
        saved=validate(dict(version=1,nodes=[a,b],wires=[wire]))
        self.assertEqual(saved['wires'][0]['to']['port'],'in0')
        b['inputs']=[]
        with self.assertRaises(ValueError):validate(dict(version=1,nodes=[a,b],wires=[wire]))

    def test_bounds_types_and_arbitrary_markup_are_data_only(self):
        document=empty();document['nodes']=[node('cpu')]
        document['nodes'][0].update(label='<script>alert(1)</script>', html='<img src=x>')
        saved=validate(document)
        self.assertEqual(saved['nodes'][0]['label'], '<script>alert(1)</script>')
        self.assertNotIn('html', saved['nodes'][0])
        for bad in [None, {}, {'version':True,'nodes':[],'wires':[]}, {'version':1,'nodes':[node('cpu')]*151,'wires':[]}]:
            with self.subTest(bad=type(bad)), self.assertRaises(ValueError): validate(bad)
        for key,value in [('x',float('nan')),('y',-1_000_001),('color','url(javascript:x)'),('kind',{}),('fontSize',1000)]:
            bad=copy.deepcopy(document);bad['nodes'][0][key]=value
            with self.subTest(key=key), self.assertRaises(ValueError):validate(bad)

    def test_rack_occupancy_and_board_sockets_are_canonical(self):
        rack=node('rack','rack',rackUnits=16);a=node('server','a',parent='rack',slot='U1');b=node('switch','b',parent='rack',slot='U2')
        document=dict(version=1,nodes=[rack,a,b],wires=[])
        with self.assertRaisesRegex(ValueError,'occupied'):validate(document)
        b['slot']='U3';saved=validate(document)
        self.assertEqual(saved['nodes'][1]['y'],623.64)
        board=node('motherboard','board');cpu=node('cpu','cpu',parent='board',slot='cpu')
        saved=validate(dict(version=1,nodes=[cpu,board],wires=[]))
        self.assertEqual(saved['nodes'][0]['x'],288)
        cpu['kind']='gpu'
        with self.assertRaisesRegex(ValueError,'socket'):validate(dict(version=1,nodes=[cpu,board],wires=[]))

    def test_real_connectors_cannot_be_multiply_patched_and_dangling_ids_are_rejected(self):
        nodes=[node('switch','a'),node('server','b')]
        wire=dict(id='w',**{'from':{'node':'a','port':'ETH1'},'to':{'node':'b','port':'ETH1'}})
        doc=dict(version=1,nodes=nodes,wires=[wire])
        self.assertEqual(validate(doc)['wires'][0]['end'],'arrow')
        doc['wires'].append(dict(wire,id='w2'))
        with self.assertRaisesRegex(ValueError,'already'):validate(doc)
        doc['wires']=[wire];wire['from']['node']=['bad']
        with self.assertRaises(ValueError):validate(doc)

    def test_drafts_exclude_instruction_diagrams_and_preserve_structured_answers(self):
        assignment={'quiz':{'questions':[{'id':'instruction','type':'diagram'},{'id':'answer','type':'diagram_response'}]}}
        with self.assertRaises(ValueError):_clean_responses(assignment,[{'questionId':'instruction','answer':empty()}])
        answer=empty();answer['nodes']=[node('process')]
        self.assertEqual(_clean_responses(assignment,[{'questionId':'answer','answer':answer}])[0]['answer'],validate(answer))
        self.assertIsNone(_clean_responses(assignment,[{'questionId':'answer','answer':None}])[0]['answer'])


class PersonalDiagramTests(unittest.TestCase):
    def test_parser_admission_is_bounded_and_released(self):
        entered=[threading.Event(),threading.Event()];release=threading.Event();lock=threading.Lock();count=0
        def parse(*args):
            nonlocal count
            with lock:index=count;count+=1
            entered[index].set()
            release.wait(3)
            return {'valid':True,'nodes':[],'source':''}
        def request_parse():
            with self.app.test_client() as client:
                return client.post('/api/lab-diagrams/python/parse',headers=self.headers,json={'source':'print(1)'}).status_code
        with patch('lab_diagrams.parse_program',side_effect=parse),ThreadPoolExecutor(max_workers=2) as pool:
            jobs=[pool.submit(request_parse) for _ in range(2)]
            try:
                self.assertTrue(all(event.wait(2) for event in entered))
                self.assertEqual(request_parse(),429)
            finally:release.set()
            self.assertEqual([job.result() for job in jobs],[200,200])
        self.assertEqual(request_parse(),200)

    def test_parse_is_private_rate_bounded_and_does_not_execute_source(self):
        url='/api/lab-diagrams/python/parse'
        self.assertEqual(self.client.post(url,json={'source':'print(1)'}).status_code,200)
        target=Path(self.temp.name)/'parse-must-not-write'
        code=f'open({str(target)!r}, "w").write("not executed")'
        parsed=self.client.post(url,headers=self.headers,json={'source':code})
        self.assertEqual(parsed.status_code,200,parsed.json)
        self.assertTrue(parsed.json['data']['valid']);self.assertFalse(target.exists())
        self.assertEqual(parsed.headers['Cache-Control'],'private, no-store')
        self.assertTrue(any(n['kind']=='py_call' for n in parsed.json['data']['nodes']))
        for _ in range(29):self.assertEqual(self.client.post(url,headers=self.headers,json={'source':'print(1)'}).status_code,200)
        self.assertEqual(self.client.post(url,headers=self.headers,json={'source':'print(1)'}).status_code,429)
        self.assertEqual(self.client.post(url,headers={'X-User-Token':'other'},json={'source':'print(1)'}).status_code,200)

    def test_source_drafts_and_adjustable_rack_supports_roundtrip_with_existing_quotas(self):
        rack=node('rack',rackUnits=27,rackTop=False,rackBottom=True)
        document=dict(version=1,nodes=[rack],wires=[],pythonDraft='if True:\n')
        saved=validate(document)
        self.assertEqual(saved['pythonDraft'],document['pythonDraft'])
        self.assertFalse(saved['nodes'][0]['rackTop']);self.assertEqual(saved['nodes'][0]['rackUnits'],27)
        for key,value in [('rackUnits',61),('rackUnits',1.5),('rackTop','yes'),('rackBottom',0)]:
            bad=copy.deepcopy(document);bad['nodes'][0][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):validate(bad)
        document['pythonDraft']='x'*64001
        with self.assertRaises(ValueError):validate(document)

    def test_python_syntax_preview_is_authenticated_bounded_and_never_executes(self):
        url='/api/lab-diagrams/python/check'
        self.assertEqual(self.client.post(url,json={'source':'print(1)'}).status_code,200)
        good=self.client.post(url,headers=self.headers,json={'source':'class Thing:\n    def value(self):\n        return 3\n\nprint(Thing().value())\n'})
        self.assertTrue(good.json['data']['valid'])
        bad=self.client.post(url,headers=self.headers,json={'source':'return 3'})
        self.assertFalse(bad.json['data']['valid']);self.assertEqual(bad.json['data']['line'],1)
        target=Path(self.temp.name)/'must-not-exist'
        source=f'open({str(target)!r}, "w").write("not executed")'
        self.assertTrue(self.client.post(url,headers=self.headers,json={'source':source}).json['data']['valid'])
        self.assertFalse(target.exists())
        self.assertEqual(self.client.post(url,headers=self.headers,json={'source':'x'*64001}).status_code,400)

    def test_structured_program_roundtrips_and_rejects_invalid_graphs(self):
        parent=node('variable','assign');parent['program']={'values':{'target':'name'},'argCount':0,'order':0}
        child=node('py_input','input');child['program']={'values':{'arg0':'"Name: "'},'argCount':1,'order':0,'parent':'assign','slot':'value'}
        doc=dict(version=1,nodes=[parent,child],wires=[])
        created=self.client.post('/api/lab-diagrams',headers=self.headers,json=dict(name='Python',document=doc,revision=0))
        self.assertEqual(created.status_code,200,created.json)
        saved=self.client.get('/api/lab-diagrams/'+created.json['data']['id'],headers=self.headers).json['data']
        self.assertEqual(saved['document']['nodes'][1]['program']['values']['arg0'],'"Name: "')
        for change in ('missing','cycle','long','duplicate'):
            bad=copy.deepcopy(doc)
            if change=='missing':bad['nodes'][1]['program']['parent']='missing'
            elif change=='cycle':bad['nodes'][0]['program'].update(parent='input',slot='arg0')
            elif change=='long':bad['nodes'][1]['program']['values']['arg0']='x'*2049
            else:bad['nodes'].append(dict(copy.deepcopy(child),id='another'))
            with self.subTest(change=change),self.assertRaises(ValueError):validate(bad)

    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.app=Flask(__name__)
        eagle=types.SimpleNamespace(_require_teacher=lambda r:{'email':'teacher'} if r.headers.get('X-Teacher-Token')=='teacher' else None,
            _require_user=lambda r:{'email':r.headers['X-User-Token']} if r.headers.get('X-User-Token') in ('student','other') else None)
        self.store=register(self.app,eagle,Path(self.temp.name));self.client=self.app.test_client();self.headers={'X-User-Token':'student'}

    def create(self):
        return self.client.post('/api/lab-diagrams',headers=self.headers,json=dict(name='My diagram',document=empty(),revision=0))

    def test_auth_isolation_cas_revision_and_deletion(self):
        self.assertEqual(self.client.get('/api/lab-diagrams').status_code,401)
        row=self.create().json['data'];url='/api/lab-diagrams/'+row['id']
        self.assertEqual(self.client.get(url,headers={'X-User-Token':'other'}).status_code,404)
        changed=dict(row['document'],nodes=[node('cpu')]);payload=dict(name='Changed',document=changed,revision=1)
        self.assertEqual(self.client.put(url,headers=self.headers,json=payload).status_code,200)
        conflict=self.client.put(url,headers=self.headers,json=payload)
        self.assertEqual(conflict.status_code,409);self.assertEqual(conflict.json['data']['revision'],2)
        self.assertEqual(self.client.delete(url,headers=self.headers,json={'revision':1}).status_code,409)
        self.assertEqual(self.client.delete(url,headers=self.headers,json={'revision':2}).status_code,200)
        self.assertEqual(self.client.get(url,headers=self.headers).status_code,404)
        self.assertEqual(self.client.put(url,headers=self.headers,json=dict(name='Stale recreation',document=empty(),revision=0)).status_code,404)

    def test_quota_private_cache_headers_and_account_cleanup(self):
        for _ in range(40):self.assertEqual(self.create().status_code,200)
        self.assertEqual(self.create().status_code,400)
        self.assertEqual(self.client.get('/api/lab-diagrams',headers=self.headers).headers['Cache-Control'],'private, no-store')
        self.store.delete_account('student');self.assertEqual(self.client.get('/api/lab-diagrams',headers=self.headers).json['data'],[])
        self.assertEqual(self.create().status_code,200)

    def test_bad_payloads_fail_without_writing(self):
        for doc in [None,{},dict(version=1,nodes=[node('cpu',parent='missing',slot='cpu')],wires=[])]:
            self.assertEqual(self.client.post('/api/lab-diagrams',headers=self.headers,json=dict(name='bad',document=doc,revision=0)).status_code,400)
        self.assertEqual(self.client.get('/api/lab-diagrams',headers=self.headers).json['data'],[])

    def test_corrupt_saved_data_is_not_silently_replaced(self):
        row=self.create().json['data'];path=self.store.path('student',row['id']);path.write_text('{corrupt',encoding='utf-8')
        url='/api/lab-diagrams/'+row['id']
        self.assertEqual(self.client.get(url,headers=self.headers).status_code,503)
        self.assertEqual(self.client.put(url,headers=self.headers,json=dict(name='Replace',document=empty(),revision=0)).status_code,503)
        self.assertEqual(path.read_text(encoding='utf-8'),'{corrupt')


from tests import test_assignments as fixture
eagle=fixture.eagle


class DiagramReportIntegrationTests(unittest.TestCase):
    setUp=fixture.AssignmentWorkflowTestCase.setUp
    tearDown=fixture.AssignmentWorkflowTestCase.tearDown
    teacher_headers=fixture.AssignmentWorkflowTestCase.teacher_headers
    student_headers=fixture.AssignmentWorkflowTestCase.student_headers

    def test_structured_drafts_submission_isolation_and_manual_grading(self):
        doc=empty();doc['nodes']=[node('cpu')]
        created=self.client.post('/api/assignments/create',headers=self.teacher_headers,json=dict(name='Diagram report',classId=self.class_one,assignmentType='lab_report',allowSubmissionAnyTime=True,quiz={'questions':[
            {'id':'instruction','type':'diagram','question':'Identify the component.','diagram':doc,'points':100},
            {'id':'answer','type':'diagram_response','question':'Draw a component.','diagram':empty(),'points':10}]}))
        self.assertEqual(created.status_code,200,created.json)
        assignment=created.json['assignment'];identity=assignment['id'];self.assertEqual(assignment['quiz']['totalPoints'],10)
        self.client.post('/api/assignments/update',headers=self.teacher_headers,json=dict(assignmentId=identity,active=True))
        with patch.object(eagle._lab_report_drafts,'base_dir',self.root/'drafts'):
            url='/api/lab-reports/'+identity+'/draft'
            draft=self.client.put(url,headers=self.student_headers,json=dict(revision=0,responses=[{'questionId':'answer','answer':doc}]))
            self.assertEqual(draft.status_code,200,draft.json)
            self.assertEqual(draft.json['data']['responses'][0]['answer'],validate(doc))
            self.assertEqual(self.client.get('/api/lab-reports/'+identity+'/preview',headers=self.teacher_headers).json['draft']['responses'],[])
            self.assertEqual(self.client.put(url,headers=self.student_headers,json=dict(revision=0,responses=[])).status_code,409)
            base=dict(assignmentId=identity,closedByStudent=False)
            self.assertEqual(self.client.post('/api/quiz/submit',headers=self.student_headers,json=dict(base,quizResponses=[{'questionId':'instruction','answer':doc}])).status_code,400)
            self.assertEqual(self.client.post('/api/quiz/submit',headers=self.student_headers,json=dict(base,quizResponses=[{'questionId':'answer','answer':empty()}])).status_code,400)
            submitted=self.client.post('/api/quiz/submit',headers=self.student_headers,json=dict(base,quizResponses=[{'questionId':'answer','answer':doc,'pointsEarned':1000}]))
            self.assertEqual(submitted.status_code,200,submitted.json)
            self.assertEqual(self.client.get(url,headers=self.student_headers).json['data']['responses'],[])
        saved=eagle._load_assignment(identity);sub=saved['submissions'][0]
        self.assertEqual(sub['quizResponses'][0]['answer'],validate(doc));self.assertEqual(sub['quizScore'],0)
        grade=dict(assignmentId=identity,studentEmail=self.student_email,questionId='answer',manualScore=8,revisionId=sub.get('revisionId'))
        self.assertEqual(self.client.post('/api/quiz/override-score',headers=self.teacher_headers,json=grade).status_code,200)
        self.assertEqual(eagle._load_assignment(identity)['submissions'][0]['quizScore'],8)


if __name__=='__main__':unittest.main()
