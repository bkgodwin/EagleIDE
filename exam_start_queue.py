"""Bounded, nonblocking FIFO admission for new attempts in one server process."""
from collections import OrderedDict
import secrets
import threading
import time

INTERVAL = .75
LEASE = 25
MAX_WAITERS = 1000
_queues = {}
_lock = threading.RLock()


def poll(root, exam, email, client, *, cancel=False, join=True, ticket=None):
    now=time.monotonic(); key=(exam,email.lower(),client); root=str(root.resolve())
    with _lock:
        if len(_queues)>16:
            for path,value in list(_queues.items()):
                if path!=root and not value['items']:_queues.pop(path,None)
        queue=_queues.setdefault(root,{'items':OrderedDict(),'next':0})
        items=queue['items']
        for identity,item in list(items.items()):
            if now-item['seen']>LEASE or item.get('granted') and now-item['granted']>LEASE:items.pop(identity)
        if cancel:
            items.pop(key,None)
            return {'cancelled':True}
        if not join and (key not in items or not isinstance(ticket,str) or not secrets.compare_digest(items[key]['ticket'],ticket)):
            raise ValueError('Your queue place expired. Open the exam to join again.')
        if key not in items:
            if len(items)>=MAX_WAITERS:raise ValueError('The exam start queue is full. Try again shortly.')
            # One place per student; a replacement tab joins at the back.
            for other in list(items):
                if other[1]==email.lower():items.pop(other)
            items[key]={'ticket':secrets.token_hex(16),'seen':now}
        item=items[key];item['seen']=now
        position=list(items).index(key)+1
        if position==1 and now>=queue['next']:item.setdefault('granted',now)
        ready=bool('granted' in item)
        return {'ready':ready,'ticket':item['ticket'],'position':position,'pollAfterMs':min(5000,max(1500,position*250)),'estimatedWaitSeconds':round(max(0,queue['next']-now)+(position-1)*queue.get('interval',INTERVAL),1)}


def require(root, exam, email, client, ticket=None):
    result=poll(root,exam,email,client)
    if ticket and not secrets.compare_digest(result['ticket'],str(ticket)):
        raise ValueError('Your queue place expired. Join the exam again.')
    return result


def finish(root, exam, email, client):
    with _lock:
        queue=_queues.get(str(root.resolve()))
        if queue and queue['items'].pop((exam,email.lower(),client),None):queue['next']=time.monotonic()+queue.get('interval',INTERVAL)
