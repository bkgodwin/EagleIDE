import copy
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from lab_diagrams import CATALOG, DiagramStore, validate


def node(kind, identity, **extra):
    return dict(id=identity, kind=kind, x=20, y=20, label='Synthetic circuit', color='#2563eb', fontSize=16, **extra)


def wire(a, p, b, q, **extra):
    return dict(id='wire', **{'from': dict(node=a, port=p), 'to': dict(node=b, port=q)}, **extra)


class ElectricalDiagramTests(unittest.TestCase):
    def test_neutral_and_ground_connections_can_branch_and_persist(self):
        a=node('us_three_way','a');b=node('us_switch','b');c=node('us_light','c')
        wires=[]
        for terminal in ('N','G'):
            for destination in ('b','c'):
                w=wire('a',terminal,destination,terminal);w['id']=terminal+destination;wires.append(w)
        document=dict(version=1,nodes=[a,b,c],wires=wires)
        expected=validate(document)
        with tempfile.TemporaryDirectory() as root:
            store=DiagramStore(Path(root));store.save('synthetic@example.test','b'*32,'Shared returns',document,0)
            self.assertEqual(store.get('synthetic@example.test','b'*32)['document'],expected)
        for destination in ('b','c'):
            w=wire('a','COM',destination,'COM' if destination=='b' else 'H');w['id']='hot'+destination;w['from']['multi']=True;document['wires'].append(w)
        with self.assertRaisesRegex(ValueError,'already has'):validate(document)

    def test_breakers_mount_with_double_pole_occupancy_and_bounded_fields(self):
        panel=node('us_panel','panel'); b=node('us_breaker2','b',parent='panel',slot='B1')
        doc=dict(version=1,nodes=[panel,b],wires=[])
        clean=validate(doc)
        self.assertEqual((clean['nodes'][1]['x'],clean['nodes'][1]['y']),(20+CATALOG['us_panel']['breakerX'],20+CATALOG['us_panel']['breakerY']))
        self.assertEqual(clean['nodes'][1]['amps'],30)
        bad=copy.deepcopy(doc);bad['wires']=[wire('panel','BUS1','b','LINE1')]
        with self.assertRaisesRegex(ValueError,'bus'):validate(bad)
        for slot in ('B11','B0','B13','x'):
            b['slot']=slot
            with self.subTest(slot=slot),self.assertRaises(ValueError):validate(doc)
        b['slot']='B1';doc['nodes'].append(node('us_breaker1','c',parent='panel',slot='B3'))
        with self.assertRaisesRegex(ValueError,'occupied'):validate(doc)
        doc['nodes'].pop()
        for key,value in [('switchState',{}),('switchState','TRIPPED'),('amps',True),('amps',100),('watts',60)]:
            bad=copy.deepcopy(doc);bad['nodes'][1][key]=value
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):validate(bad)

    def test_nm_breakouts_need_a_jacket_and_red_needs_three_conductors(self):
        a=node('us_three_way','a');b=node('us_three_way','b')
        jacket=wire('a','NM1','b','NM1')
        inner=wire('a','NM1_RD','a','T1');inner['id']='inner'
        doc=dict(version=1,nodes=[a,b],wires=[jacket,inner])
        self.assertEqual(validate(doc)['wires'][0]['conductors'],3)
        for value in (2,True,4,'3'):
            bad=copy.deepcopy(doc);bad['wires'][0]['conductors']=value
            with self.subTest(value=value),self.assertRaises(ValueError):validate(bad)
        bad=copy.deepcopy(doc);bad['wires'].pop(0)
        with self.assertRaisesRegex(ValueError,'jacket'):validate(bad)
        bad=copy.deepcopy(doc);bad['wires'][0]['to']['port']='COM'
        with self.assertRaisesRegex(ValueError,'media'):validate(bad)
        bad=copy.deepcopy(doc);bad['wires'][1]['to']['port']='T1';bad['wires'][1]['conductors']=3
        with self.assertRaises(ValueError):validate(bad)

    def test_ac_styles_are_canonical_and_account_documents_roundtrip(self):
        outlet=node('us_duplex','outlet');server=node('server','server')
        ac=wire('server','POWER','outlet','AC1',color='#ff0000',pattern='striped',width=.5)
        doc=dict(version=1,nodes=[outlet,server],wires=[ac])
        expected=validate(doc)
        self.assertEqual(expected['wires'][0]['color'],'#15191f')
        self.assertEqual(expected['wires'][0]['width'],4)
        self.assertEqual(expected['wires'][0]['pattern'],'solid')
        with tempfile.TemporaryDirectory() as root:
            store=DiagramStore(Path(root));store.save('synthetic@example.test','a'*32,'Circuit',doc,0)
            self.assertEqual(store.get('synthetic@example.test','a'*32)['document'],expected)
        bad=copy.deepcopy(doc);bad['nodes'][0]['switchState']='on'
        with self.assertRaises(ValueError):validate(bad)

    def test_browser_and_server_agree_on_normalized_circuit_documents(self):
        source="""
        const M=require('./static/js/diagram-model.js');M.setCatalog(require('./static/diagram-catalog.json'));
        const d=M.empty(),p=M.make('us_panel',40,50),b=M.make('us_breaker2'),r=M.make('us_240',500,50);
        d.nodes.push(p,b,r);Object.assign(b,M.electrical.mount(b,p,1));
        const w=(a,x,z,y)=>M.connect(d,{node:a.id,port:x},{node:z.id,port:y});
        w(p,'NM1',r,'NM1');w(p,'NM1_BK',b,'LOAD1');w(p,'NM1_RD',b,'LOAD2');w(p,'NM1_WH',p,'N1');w(p,'NM1_G',p,'G1');
        w(r,'NM1_BK',r,'X');w(r,'NM1_RD',r,'Y');w(r,'NM1_WH',r,'N');w(r,'NM1_G',r,'G');
        console.log(JSON.stringify(M.normalize(d)));
        """
        document=json.loads(subprocess.check_output(['node','-e',source],cwd=Path(__file__).resolve().parents[1]))
        self.assertEqual(validate(document),document)
        self.assertEqual(CATALOG['us_duplex']['aliases'],[{'group':'Rack equipment','subcategory':'Power'}])


if __name__=='__main__':unittest.main()
