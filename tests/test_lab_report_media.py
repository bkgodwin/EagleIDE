import io
import tempfile
import types
import unittest
from pathlib import Path

from flask import Flask
from PIL import Image

from lab_report_media import register
from lab_report_uploads import register as register_uploads


class LabReportMediaTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.assignment = {'assignmentType':'lab_report', 'targetClassId':'class-a', 'active':True, 'task':'', 'quiz':{'questions':[]}}
        self.enrolled = True
        self.app = Flask(__name__)
        def teacher(req, **_):
            token = req.headers.get('X-Teacher-Token')
            return {'email':token} if token in {'teacher', 'other'} else None
        eagle = types.SimpleNamespace(
            _require_admin=lambda req: req.headers.get('X-Admin-Token') == 'admin',
            _require_teacher=teacher,
            _class_dashboard_access=lambda email, cid: (email,cid) in {('teacher','class-a'),('other','class-b')},
            _require_user=lambda req: {'email':'student'} if req.headers.get('X-User-Token') == 'student' else None,
            _find_user=lambda email: {'email':email},
            _user_in_class=lambda user,cid: self.enrolled and cid == 'class-a',
            _load_assignment=lambda aid: self.assignment if aid == 'report' else None,
        )
        register(self.app, eagle, base_dir=Path(self.temp.name))
        register_uploads(self.app, eagle, Path(self.temp.name) / 'uploads')
        self.client = self.app.test_client()

    def tearDown(self):
        self.temp.cleanup()

    def upload(self, payload=None, headers=None, class_id='class-a'):
        if payload is None:
            stream=io.BytesIO()
            image=Image.new('RGB',(2200,100),'red')
            image.save(stream,'PNG',pnginfo=None)
            payload=stream.getvalue()
        return self.client.post('/api/lab-reports/images?class_id='+class_id,
            headers=headers or {'X-Teacher-Token':'teacher'}, data={'image':(io.BytesIO(payload),'picture.png')})

    def test_upload_limits_decode_and_class_authority(self):
        self.assertEqual(self.upload(headers={'X-User-Token':'student'}).status_code,403)
        self.assertEqual(self.upload(class_id='class-b').status_code,403)
        self.assertEqual(self.upload(b'<svg onload="alert(1)"></svg>').status_code,400)
        self.assertEqual(self.upload(b'x'*(5*1024*1024+1)).status_code,413)
        response=self.upload()
        self.assertEqual(response.status_code,201)
        image_id=response.json['data']['id']
        image=self.client.get('/api/lab-reports/images/'+image_id+'?class_id=class-a',headers={'X-Teacher-Token':'teacher'})
        self.assertEqual(image.status_code,200)
        self.assertEqual(image.headers['Cache-Control'],'private, no-store')
        with Image.open(io.BytesIO(image.data)) as decoded:
            self.assertEqual(decoded.format,'JPEG')
            self.assertLessEqual(max(decoded.size),1920)
            self.assertFalse(decoded.getexif())
        image.close()

    def test_images_require_references_current_membership_and_original_class(self):
        image_id=self.upload().json['data']['id']
        url='/api/lab-reports/images/'+image_id+'?assignment_id=report'
        student={'X-User-Token':'student'}
        self.assertEqual(self.client.get(url,headers=student).status_code,404)
        self.assignment['quiz']['questions']=[{'type':'text_box','question':'Look at ![Example](lab-image:'+image_id+')'}]
        self.assertEqual(self.client.get(url).status_code,403)
        with self.client.get(url,headers=student) as response:
            self.assertEqual(response.status_code,200)
        self.enrolled=False
        self.assertEqual(self.client.get(url,headers=student).status_code,403)
        self.enrolled=True
        self.assignment['targetClassId']='class-b'
        self.assertEqual(self.client.get(url,headers={'X-Teacher-Token':'other'}).status_code,404)

    def test_per_author_count_quota(self):
        self.upload()
        folder=next(Path(self.temp.name).iterdir())
        for index in range(100):
            (folder/f'{index:032x}.jpg').write_bytes(b'fixture')
        self.assertEqual(self.upload().status_code,413)

    def test_dedicated_image_item_authorizes_only_original_class(self):
        image_id=self.upload().json['data']['id']
        self.assignment['quiz']['questions']=[{'id':'image','type':'image','mediaId':image_id,'question':'Instructions'}]
        with self.client.get('/api/lab-reports/images/'+image_id+'?assignment_id=report',headers={'X-User-Token':'student'}) as response:
            self.assertEqual(response.status_code,200)

    def test_video_upload_type_limits_reference_membership_and_range_reads(self):
        # Container header fixture exercises media dispatch, not codec decoding.
        payload=b'\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm'+b'\x00'*40
        def upload(content=payload, mime='video/webm', headers=None):
            return self.client.post('/api/lab-reports/videos?class_id=class-a',headers=headers or {'X-Teacher-Token':'teacher'},
                data={'video':(io.BytesIO(content),'demo.webm',mime)})
        self.assertEqual(upload(headers={'X-User-Token':'student'}).status_code,403)
        self.assertEqual(upload(b'<html>not a video</html>').status_code,400)
        self.assertEqual(upload(mime='text/html').status_code,400)
        self.assertEqual(upload(b'x'*(50*1024*1024+1)).status_code,413)
        uploaded=upload()
        self.assertEqual(uploaded.status_code,201,uploaded.json)
        video_id=uploaded.json['data']['id']
        url='/api/lab-reports/videos/'+video_id+'?assignment_id=report'
        student={'X-User-Token':'student'}
        self.assertEqual(self.client.get(url,headers=student).status_code,404)
        self.assignment['quiz']['questions']=[{'id':'video','type':'video','mediaId':video_id}]
        with self.client.get(url,headers={**student,'Range':'bytes=0-3'}) as response:
            self.assertEqual(response.status_code,206)
            self.assertEqual(response.data,payload[:4])
            self.assertEqual(response.headers['Content-Type'],'video/webm')
            self.assertEqual(response.headers['X-Content-Type-Options'],'nosniff')
            self.assertEqual(response.headers['Cache-Control'],'private, no-store')
        self.enrolled=False
        self.assertEqual(self.client.get(url,headers=student).status_code,403)
        self.enrolled=True
        self.assignment['targetClassId']='class-b'
        self.assertEqual(self.client.get(url,headers={'X-Teacher-Token':'other'}).status_code,404)


if __name__ == '__main__':
    unittest.main()
