"""Owner-private searchable question-bank index, separate from exam state locks."""
import json
import re
import sqlite3
import threading
from pathlib import Path
from flask import jsonify, request

lock=threading.RLock()


def index(path):
    path=Path(path)
    signature=str((path.stat().st_mtime_ns,path.stat().st_size)) if path.exists() else 'missing'
    path.parent.mkdir(parents=True,exist_ok=True)
    database=path.with_suffix('.index.sqlite3')
    connection=sqlite3.connect(database,timeout=10)
    database.chmod(0o600)
    try:
        connection.execute('CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT)')
        connection.execute('CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,question TEXT,type TEXT,topic TEXT,classes TEXT,position INTEGER)')
        connection.execute('CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(id UNINDEXED,doc)')
        prior=connection.execute("SELECT value FROM meta WHERE key='signature'").fetchone()
        if not prior or prior[0]!=signature:
            values=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
            if not isinstance(values,dict):raise ValueError('The question bank is invalid; restore its private backup')
            connection.execute('DELETE FROM entries');connection.execute('DELETE FROM words')
            classes={}
            for position,(identity,q) in enumerate(values.items()):
                encoded=json.dumps(q,ensure_ascii=False,separators=(',',':'))
                contexts=q.get('archiveClasses',[])
                classes.update({c['id']:c for c in contexts})
                connection.execute('INSERT INTO entries VALUES(?,?,?,?,?,?)',(identity,encoded,q.get('type',''),q.get('topic',''),json.dumps([c['id'] for c in contexts]),position))
                connection.execute('INSERT INTO words VALUES(?,?)',(identity,encoded))
            for key,value in [('signature',signature),('classes',json.dumps(list(classes.values()))),('bytes',str(path.stat().st_size if path.exists() else 0))]:
                connection.execute('INSERT OR REPLACE INTO meta VALUES(?,?)',(key,value))
            connection.commit()
    except Exception:
        connection.close()
        raise
    return connection


def query(path):
    try:
        offset=int(request.args.get('offset',0));limit=int(request.args.get('limit',100))
        if not 0<=offset<=3000 or not 1<=limit<=100:raise ValueError('Choose a valid question-bank page')
        query=str(request.args.get('q',''))[:200]
        selected=str(request.args.get('classId',''))[:100]
        kind=str(request.args.get('type',''))[:40];topic=str(request.args.get('topic',''))[:120]
        with lock:
            connection=index(path)
            try:
                clauses=[];parameters=[]
                tokens=re.findall(r'\w+',query,flags=re.UNICODE)
                if tokens:
                    clauses.append('id IN (SELECT id FROM words WHERE words MATCH ?)')
                    parameters.append(' AND '.join('"'+t.replace('"','""')+'"*' for t in tokens))
                if selected=='unclassified':clauses.append("classes='[]'")
                elif selected:clauses.append('classes LIKE ?');parameters.append('%'+json.dumps(selected)+'%')
                if kind:clauses.append('type=?');parameters.append(kind)
                if topic:clauses.append('topic=?');parameters.append(topic)
                where=' WHERE '+' AND '.join(clauses) if clauses else ''
                total=connection.execute('SELECT COUNT(*) FROM entries'+where,parameters).fetchone()[0]
                rows=connection.execute('SELECT id,question FROM entries'+where+' ORDER BY position DESC LIMIT ? OFFSET ?',[*parameters,limit,offset]).fetchall()
                metadata=dict(connection.execute('SELECT key,value FROM meta'))
                count=connection.execute('SELECT COUNT(*) FROM entries').fetchone()[0]
                topics=[r[0] for r in connection.execute("SELECT DISTINCT topic FROM entries WHERE topic<>'' ORDER BY topic LIMIT 300")]
                return jsonify(ok=True,questions=[{'archiveId':identity,**json.loads(q)} for identity,q in rows],total=total,offset=offset,limit=limit,
                               classes=sorted(json.loads(metadata.get('classes','[]')),key=lambda c:c['name'].casefold()),topics=topics,
                               capacity={'entries':count,'maxEntries':3000,'bytes':int(metadata.get('bytes','0')),'maxBytes':32*1024*1024})
            finally:connection.close()
    except (OSError,ValueError,sqlite3.Error):
        return jsonify(ok=False,error='Question bank search is unavailable. Existing exams remain usable.'),503


def mutate(eagle,path):
    data=request.get_json(silent=True)
    if not isinstance(data,dict) or not isinstance(data.get('archiveId'),str) or not re.fullmatch('[a-f0-9]{64}',data['archiveId']):
        return jsonify(ok=False,error='Choose a question-bank entry'),400
    try:
        with lock:
            entries=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
            if data['archiveId'] not in entries:return jsonify(ok=False,error='Question-bank entry not found'),404
            if request.method=='DELETE':entries.pop(data['archiveId'])
            else:
                tags=data.get('tags',[])
                if not isinstance(tags,list) or len(tags)>12 or any(not isinstance(t,str) or not 1<=len(t.strip())<=60 for t in tags):return jsonify(ok=False,error='Use at most 12 short tags'),400
                entries[data['archiveId']]['archiveTags']=sorted(set(t.strip() for t in tags))
            eagle._write_json_file_atomic(path,entries)
        return jsonify(ok=True)
    except (OSError,ValueError):return jsonify(ok=False,error='Could not update the question bank'),503
