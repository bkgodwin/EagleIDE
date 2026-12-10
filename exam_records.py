"""Private immutable exam evidence; JSON remains the atomic publication pointer.

Objects commit before references are published. A failed JSON save may leave an
unreferenced object, never a reference to unwritten evidence. Legacy inline
records are accepted and externalized on their next ordinary save.
"""
from __future__ import annotations

import copy
from contextlib import contextmanager
import hashlib
import json
import re
import sqlite3
import threading
from collections import OrderedDict
from pathlib import Path

MAX_OBJECT_BYTES = 8 * 1024 * 1024
MAX_STORE_BYTES = 2 * 1024 * 1024 * 1024
_stores = OrderedDict()
_lock = threading.RLock()


class Record(dict):
    def __init__(self, metadata, refs, store):
        super().__init__(metadata)
        self.refs, self.store = dict(refs), store

    def __getitem__(self, key):
        if key in self.refs and not dict.__contains__(self, key):
            dict.__setitem__(self, key, self.store.read(self.refs[key]))
        return dict.__getitem__(self, key)

    def get(self, key, default=None):
        return self[key] if key in self else default

    def __contains__(self, key):
        return dict.__contains__(self, key) or key in self.refs

    def items(self):
        for key in self.refs:
            self[key]
        return dict.items(self)

    def __copy__(self):
        return Record(dict(dict.items(self)), self.refs, self.store)

    def __deepcopy__(self, memo):
        result = Record({}, self.refs, self.store)
        memo[id(self)] = result
        dict.update(result, {k: copy.deepcopy(v, memo) for k, v in dict.items(self)})
        return result


class Store:
    def __init__(self, root):
        self.path = Path(root) / '.exam-records.sqlite3'
        self.lock = threading.RLock()
        self.cache = OrderedDict()
        self.read_count = 0

    @contextmanager
    def connect(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, timeout=10)
        self.path.chmod(0o600)
        connection.execute('PRAGMA journal_mode=WAL')
        connection.execute('CREATE TABLE IF NOT EXISTS objects (hash TEXT PRIMARY KEY, payload BLOB NOT NULL)')
        connection.execute('CREATE TABLE IF NOT EXISTS size (id INTEGER PRIMARY KEY CHECK(id=1), bytes INTEGER NOT NULL)')
        connection.execute('INSERT OR IGNORE INTO size VALUES(1,0)')
        connection.execute('CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, exam TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, at REAL NOT NULL, detail TEXT NOT NULL)')
        connection.execute('CREATE INDEX IF NOT EXISTS audit_exam ON audit(exam,id)')
        connection.execute('CREATE TABLE IF NOT EXISTS audit_receipts (event TEXT PRIMARY KEY)')
        connection.commit()
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def write(self, value):
        encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
        if len(encoded) > MAX_OBJECT_BYTES:
            raise ValueError('Exam evidence exceeds its 8 MB object limit')
        identity = hashlib.sha256(encoded).hexdigest()
        with self.lock, self.connect() as connection:
            connection.execute('BEGIN IMMEDIATE')
            if not connection.execute('SELECT 1 FROM objects WHERE hash=?', (identity,)).fetchone():
                total = connection.execute('SELECT bytes FROM size WHERE id=1').fetchone()[0]
                if total + len(encoded) > MAX_STORE_BYTES:
                    raise OSError('Exam evidence storage is full; retained evidence has not been removed')
                connection.execute('INSERT INTO objects VALUES(?,?)', (identity, encoded))
                connection.execute('UPDATE size SET bytes=bytes+? WHERE id=1', (len(encoded),))
        return identity

    def read(self, identity):
        if not isinstance(identity, str) or not re.fullmatch(r'[a-f0-9]{64}', identity):
            raise ValueError('Invalid exam evidence reference')
        with self.lock:
            encoded = self.cache.get(identity)
            if encoded is None:
                if not self.path.is_file():
                    raise OSError('Exam evidence storage is unavailable')
                with self.connect() as connection:
                    row = connection.execute('SELECT payload FROM objects WHERE hash=?', (identity,)).fetchone()
                if row is None:
                    raise OSError('Exam evidence is unavailable; restore the exam evidence backup')
                encoded = bytes(row[0])
                if hashlib.sha256(encoded).hexdigest() != identity:
                    raise OSError('Exam evidence checksum failed')
                self.read_count += 1
                self.cache[identity] = encoded
                while sum(map(len, self.cache.values())) > 8 * 1024 * 1024:
                    self.cache.popitem(last=False)
            return self.hydrate(json.loads(encoded))

    def audit(self, exam, actor, action, detail):
        import time
        detail=dict(detail);event=detail.pop('_eventId',None);at=detail.pop('_eventAt',time.time())
        encoded = json.dumps(detail, ensure_ascii=False, separators=(',', ':'))
        if len(encoded.encode('utf-8')) > 32000:
            detail={'evidenceRef':self.write(detail),'description':'Full audit detail stored as immutable evidence'}
            encoded=json.dumps(detail,separators=(',',':'))
        with self.lock, self.connect() as connection:
            if event:
                cursor=connection.execute('INSERT OR IGNORE INTO audit_receipts(event) VALUES(?)',(event,))
                if not cursor.rowcount:return
            connection.execute('INSERT INTO audit(exam,actor,action,at,detail) VALUES(?,?,?,?,?)', (exam, actor, action, at, encoded))

    def audits(self, exam, before=2**63-1):
        with self.lock, self.connect() as connection:
            return [{'id': row[0], 'actor': row[1], 'action': row[2], 'at': row[3], 'detail': json.loads(row[4])} for row in connection.execute('SELECT id,actor,action,at,detail FROM audit WHERE exam=? AND id<? ORDER BY id DESC LIMIT 100', (exam, before))]

    def audit_detail(self, exam, identity):
        with self.lock, self.connect() as connection:
            row=connection.execute('SELECT detail FROM audit WHERE exam=? AND id=?',(exam,identity)).fetchone()
        if not row:raise ValueError('Audit event not found')
        detail=json.loads(row[0])
        return self.read(detail['evidenceRef']) if 'evidenceRef' in detail else detail

    def hydrate(self, value):
        if isinstance(value, list):
            return [self.hydrate(item) for item in value]
        if not isinstance(value, dict):
            return value
        refs = value.get('_examRefs', {})
        metadata = {k: self.hydrate(v) for k, v in value.items() if k != '_examRefs' and k not in refs}
        return Record(metadata, refs, self) if refs else metadata

    def compact_record(self, record, fields):
        result = dict(dict.items(record))
        refs = dict(record.refs) if isinstance(record, Record) else {}
        for field in fields:
            if field == 'quiz' and isinstance(record, Record) and field in refs:
                result.pop(field, None)
                continue
            if dict.__contains__(record, field):
                value = dict.__getitem__(record, field)
                if field == 'history':
                    value = [self.compact_record(item, ('quizResponses', 'history')) for item in value if isinstance(item, dict)]
                refs[field] = self.write(value)
            result.pop(field, None)
        if refs:
            result['_examRefs'] = refs
        return result

    def compact(self, assignment):
        result = dict(assignment)
        students = {}
        for email, state in (assignment.get('examStudents') or {}).items():
            attempts = []
            for attempt in state.get('attempts', []):
                if 'totalPoints' not in attempt:
                    attempt['totalPoints'] = attempt['quiz'].get('totalPoints', 0)
                if 'questionCount' not in attempt:
                    attempt['questionCount'] = sum(q.get('type') not in {'text_box', 'image', 'video', 'diagram'} for q in attempt['quiz'].get('questions', []))
                if attempt.get('status') in {'submitted', 'closed'} and ('progress' not in attempt or dict.__contains__(attempt, 'responses')):
                    from lab_exams import answered
                    answers = {r['questionId']: r.get('answer') for r in attempt.get('responses', [])}
                    attempt['progress'] = [answered(q, answers.get(q['id'])) for q in attempt['quiz']['questions'] if q.get('type') not in {'text_box','image','video','diagram'}]
                    attempt['answeredCount'] = sum(attempt['progress'])
                attempts.append(self.compact_record(attempt, ('quiz', 'responses', 'task')))
            students[email] = {**state, 'attempts': attempts}
        if 'examStudents' in assignment:result['examStudents'] = students
        result['submissions'] = [self.compact_record(sub, ('quizResponses', 'history')) for sub in assignment.get('submissions', [])]
        return result


def store(root):
    key = str(Path(root).resolve())
    with _lock:
        if key not in _stores:
            if len(_stores) >= 8:
                _stores.popitem(last=False)
            _stores[key] = Store(key)
        return _stores[key]


def load(root, assignment):
    return store(root).hydrate(assignment) if assignment.get('assignmentType') == 'exam' else assignment


def compact(root, assignment):
    return store(root).compact(assignment) if assignment.get('assignmentType') == 'exam' else assignment
