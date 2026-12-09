"""Private OpenRouter configuration and bounded transport for the shared AI queue."""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time

from flask import jsonify, request
from cryptography.fernet import InvalidToken

BASE = 'https://openrouter.ai/api/v1'
FEATURES = ('default', 'grading', 'notebook', 'explain', 'chat', 'exam_questions')
MODEL_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._~:/+\-]{0,199}')
SECRET = 'ai_openrouter_key_encrypted'
_catalogs = {}
_catalog_lock = threading.Lock()
_admin_slot = threading.BoundedSemaphore(1)


class ProviderError(ValueError):
    def __init__(self, message, status=502, retry_after=0):
        super().__init__(message)
        self.status, self.retry_after = status, retry_after


def normalize(partial):
    if 'ai_provider' in partial and (not isinstance(partial['ai_provider'],str) or partial['ai_provider'] not in {'ollama', 'openrouter'}):
        raise ValueError('Choose Ollama or OpenRouter')
    if 'ai_openrouter_models' in partial:
        models = partial['ai_openrouter_models']
        if not isinstance(models, dict) or set(models) - set(FEATURES):
            raise ValueError('Invalid AI application model settings')
        if any(not isinstance(model, str) or (model and not MODEL_ID.fullmatch(model)) for model in models.values()):
            raise ValueError('Choose a valid OpenRouter model ID')
        partial['ai_openrouter_models'] = {feature: models.get(feature, '').strip() for feature in FEATURES}
    return partial


def public_config(config):
    return {key: value for key, value in config.items() if not key.startswith('ai_openrouter_key')}


def key_for(eagle, config=None):
    encrypted = (config or eagle._load_config()).get(SECRET)
    if not encrypted:
        raise ProviderError('OpenRouter is not connected. Ask an administrator to connect an API key.', 422)
    try:
        return eagle._admin_cipher().decrypt(encrypted.encode()).decode()
    except (InvalidToken, UnicodeError, ValueError):
        raise ProviderError('The saved OpenRouter key cannot be decrypted. An administrator must reconnect it.', 422) from None


def fingerprint(config):
    return hashlib.sha256(str(config.get(SECRET) or '').encode()).hexdigest()


def model_for(config, feature='default'):
    models = config.get('ai_openrouter_models') or {}
    model = models.get(feature) or models.get('default') or ''
    if not MODEL_ID.fullmatch(str(model)):
        raise ProviderError('No OpenRouter model is selected for this application. Ask an administrator to choose one.', 422)
    return model


def model_metadata(model):
    with _catalog_lock:
        return next((m for _,models in reversed(list(_catalogs.values())) for m in models if m['id']==model),None)


def reasoning_for(model,enabled):
    """Honor known capability limits; unknown/dynamic models use gateway best effort."""
    metadata=model_metadata(model)
    info=(metadata or {}).get('reasoning') or {}
    supported=(metadata or {}).get('supported_parameters',[])
    if metadata is not None and not info and not {'reasoning','reasoning_effort'}.intersection(supported):
        return None,'This model does not advertise a thinking control; its default behavior was used.'
    control={'enabled':enabled,'exclude':True}
    if info.get('mandatory') and not enabled:
        control={'exclude':True}
        efforts=info.get('supported_efforts')
        if isinstance(efforts,list):
            lowest=next((e for e in ('minimal','low','medium','high','xhigh','max') if e in efforts),None)
            if lowest:control['effort']=lowest
        return control,'This model requires thinking; its lowest advertised effort was requested where available.'
    if enabled and info.get('supports_max_tokens'):control['max_tokens']=1024
    return control,'Thinking was requested.' if enabled else 'Thinking off was requested; some models may still reason internally.'


def error_for(status, retry_after=0):
    messages = {400:'OpenRouter rejected the model parameters. Check the selected model and its supported features.',
                401:'OpenRouter rejected the API key. Ask an administrator to reconnect it.',
                402:'OpenRouter credits or the API key spending allowance are exhausted. Ask an administrator to check billing.',
                403:'OpenRouter blocked this request. Check the key permissions, spending limits and provider policy.',
                404:'The selected OpenRouter model is unavailable. Ask an administrator to refresh models and select another.',
                408:'OpenRouter timed out. Please try again.',
                429:'OpenRouter is rate limited. The shared queue will retry after a short pause.',
                502:'The selected OpenRouter model could not complete this request. Please retry or select another model.',
                503:'No OpenRouter provider is currently available for the selected model. Please retry shortly.'}
    return ProviderError(messages.get(status, f'OpenRouter request failed (HTTP {status}).'),
                         status if status in {429,503} else 504 if status==408 else 502,
                         retry_after if status in {429,503} else 0)


def http_json(eagle, method, path, key, *, payload=None, timeout=120, limit=None):
    """Never follow a redirect carrying the bearer key; never expose raw bodies/errors."""
    response = None
    try:
        headers = {'Authorization':'Bearer '+key, 'Content-Type':'application/json', 'X-Title':'EagleIDE'}
        kwargs = {'headers':headers, 'timeout':(5, timeout), 'stream':True, 'allow_redirects':False}
        if payload is not None:
            kwargs['json'] = payload
        response = getattr(eagle.requests, method)(BASE+path, **kwargs)
        if not 200 <= response.status_code < 300:
            raise error_for(response.status_code, eagle._retry_after_seconds(response))
        limit = limit or eagle.MAX_AI_HTTP_RESPONSE_BYTES
        if int(response.headers.get('Content-Length') or 0) > limit:
            raise ProviderError('OpenRouter returned an oversized response.')
        body = bytearray()
        deadline = time.monotonic()+timeout
        for chunk in response.iter_content(chunk_size=16384):
            if time.monotonic()>deadline:
                raise ProviderError('OpenRouter response timed out. Please retry.',504)
            body.extend(chunk)
            if len(body)>limit:
                raise ProviderError('OpenRouter returned an oversized response.')
        data = json.loads(body.decode())
        if not isinstance(data, dict):
            raise ProviderError('OpenRouter returned an invalid response.')
        if data.get('error'):
            error=data['error'] if isinstance(data['error'],dict) else {}
            raise error_for(error.get('code') if type(error.get('code')) is int else 502)
        return data
    except ProviderError:
        raise
    except eagle.requests.exceptions.Timeout:
        raise ProviderError('OpenRouter did not respond in time. Please retry; a timed-out generation may still be billed.',504) from None
    except eagle.requests.exceptions.RequestException:
        raise ProviderError('Could not reach OpenRouter. Check the EagleIDE server network and try again.') from None
    except (ValueError, TypeError, UnicodeError):
        raise ProviderError('OpenRouter returned an invalid response.') from None
    finally:
        if response is not None:
            response.close()


def catalog(eagle, key, *, refresh=False):
    identity = hashlib.sha256(key.encode()).hexdigest()
    with _catalog_lock:
        cached = _catalogs.get(identity)
        if cached and not refresh and time.monotonic()-cached[0]<600:
            return cached[1]
    # Validate the key rather than treating the public models list as a key test.
    http_json(eagle,'get','/key',key,timeout=15,limit=65536)
    data = http_json(eagle,'get','/models/user',key,timeout=20,limit=4*1024*1024)
    models = []
    if not isinstance(data.get('data'),list) or len(data['data'])>4000:
        raise ProviderError('OpenRouter returned an invalid model catalog.')
    for model in data['data']:
        if not isinstance(model,dict) or not MODEL_ID.fullmatch(str(model.get('id') or '')):
            continue
        architecture=model.get('architecture') or {}
        if architecture.get('output_modalities') and 'text' not in architecture['output_modalities']:
            continue
        models.append({'id':model['id'],'name':str(model.get('name') or model['id'])[:200],
                       'context_length':model.get('context_length') if type(model.get('context_length')) is int else 0,
                       'supported_parameters':[p for p in model.get('supported_parameters',[]) if p in {'response_format','structured_outputs','reasoning','reasoning_effort'}],
                       'reasoning':{k:v for k,v in (model.get('reasoning') or {}).items() if k in {'mandatory','supported_efforts','supports_max_tokens'}},
                       'pricing':{k:str((model.get('pricing') or {}).get(k,''))[:40] for k in ('prompt','completion')}})
    models.sort(key=lambda m:m['name'].lower())
    with _catalog_lock:
        if len(_catalogs)>=4:_catalogs.pop(next(iter(_catalogs)))
        _catalogs[identity]=(time.monotonic(),models)
    return models


def perform(eagle, job):
    try:
        config=eagle._load_config()
        if config.get('ai_provider')!='openrouter' or fingerprint(config)!=job.get('credential_fingerprint'):
            raise ProviderError('AI connection settings changed. Please retry this request.',409)
        key=key_for(eagle,config)
        result=http_json(eagle,'post','/chat/completions',key,payload=job['payload'],timeout=eagle._bounded_int(job.get('timeout'),120,eagle.AI_MIN_TIMEOUT_SECONDS,eagle.AI_MAX_TIMEOUT_SECONDS))
        choices=result.get('choices')
        if not isinstance(choices,list) or not choices or not isinstance(choices[0],dict):
            raise ProviderError('OpenRouter returned no completion. Please retry.')
        choice=choices[0]
        if choice.get('error'):
            raise error_for(502)
        reason=choice.get('finish_reason')
        text=(choice.get('message') or {}).get('content')
        if reason in {'length','content_filter','error'}:
            failure={'ok':False,'error':'OpenRouter stopped before completing a usable response ('+reason+'). Try thinking off, a shorter request or another model.','status':422}
            if reason=='length' and job.get('kind')=='exam-question' and isinstance(text,str) and key not in text:
                failure['raw_output']=text[:16000]
                failure['raw_output_truncated']=len(text)>16000
            eagle._record_ai_failure()
            return failure
        if not isinstance(text,str) or not text.strip() or len(text)>eagle.MAX_AI_RESPONSE_CHARS:
            raise ProviderError('OpenRouter returned an empty, invalid or oversized answer. Try another model.')
        if key in text:
            raise ProviderError('OpenRouter returned an unusable response. No answer was retained.')
        if job.get('unwrap_json_result'):
            try:
                wrapped=json.loads(text)
                if not isinstance(wrapped,dict) or not isinstance(wrapped.get('result'),list):raise ValueError()
                text=json.dumps(wrapped['result'],ensure_ascii=False)
            except (ValueError,TypeError):
                raise ProviderError('OpenRouter returned invalid structured grading data. No score was saved.',422) from None
        eagle._record_ai_success()
        return {'ok':True,'text':text.strip(),'done_reason':reason or ''}
    except ProviderError as exc:
        if exc.status != 409:eagle._record_ai_failure(retry_after=exc.retry_after)
        return {'ok':False,'error':str(exc),'status':exc.status,'retry_after':exc.retry_after}
    except Exception:
        eagle._record_ai_failure()
        return {'ok':False,'error':'The OpenRouter request could not be completed. Please retry.','status':502}


def register(app,eagle):
    def settings():
        config=eagle._load_config()
        return {'provider':config.get('ai_provider','ollama'),'connected':bool(config.get(SECRET)),
                'models':config.get('ai_openrouter_models') or {}}

    @app.route('/api/admin/ai/openrouter',methods=['GET','POST'])
    def configuration():
        if not eagle._require_admin(request):return jsonify(ok=False,error='Admin token required'),401
        if request.method=='GET':return jsonify(ok=True,**settings())
        data=request.get_json(silent=True)
        if not isinstance(data,dict):return jsonify(ok=False,error='Settings must be an object'),400
        if not _admin_slot.acquire(blocking=False):return jsonify(ok=False,error='Another AI settings operation is running. Retry shortly.'),409
        try:
            config=eagle._load_config()
            partial=normalize({'ai_provider':data.get('provider',config.get('ai_provider','ollama')),
                               'ai_openrouter_models':data.get('models',config.get('ai_openrouter_models') or {})})
            if data.get('disconnect') is True:
                partial.update({SECRET:'','ai_provider':'ollama'})
            else:
                key=data.get('apiKey')
                if key is not None and (not isinstance(key,str) or not 16<=len(key.strip())<=512 or any(c.isspace() for c in key.strip())):
                    raise ValueError('Enter a valid OpenRouter API key')
                if key or partial['ai_provider']=='openrouter':
                    key=key.strip() if key else key_for(eagle,config)
                    models=catalog(eagle,key,refresh=bool(data.get('refresh')))
                    ids={m['id'] for m in models}
                    if any(m and m not in ids for m in partial['ai_openrouter_models'].values()):
                        raise ValueError('A selected model is unavailable to this key. Refresh models and choose another.')
                    if partial['ai_provider']=='openrouter':model_for(partial)
                    if data.get('apiKey'):partial[SECRET]=eagle._admin_cipher().encrypt(key.encode()).decode()
            eagle._update_config(partial)
            eagle._reset_ai_runtime_state()
            return jsonify(ok=True,**settings())
        except ProviderError as exc:return jsonify(ok=False,error=str(exc)),exc.status
        except (ValueError,TypeError):return jsonify(ok=False,error='Check the API key and choose available models, including a default model.'),400
        except OSError:return jsonify(ok=False,error='Could not save AI settings. Please retry.'),503
        finally:_admin_slot.release()

    @app.post('/api/admin/ai/openrouter/models')
    def models():
        if not eagle._require_admin(request):return jsonify(ok=False,error='Admin token required'),401
        data=request.get_json(silent=True)
        if not isinstance(data,dict):return jsonify(ok=False,error='Settings must be an object'),400
        if not _admin_slot.acquire(blocking=False):return jsonify(ok=False,error='Another AI settings operation is running. Retry shortly.'),409
        try:
            key=data.get('apiKey') or key_for(eagle)
            if not isinstance(key,str) or not 16<=len(key.strip())<=512 or any(c.isspace() for c in key.strip()):raise ValueError()
            return jsonify(ok=True,models=catalog(eagle,key.strip(),refresh=True))
        except ProviderError as exc:return jsonify(ok=False,error=str(exc)),exc.status
        except ValueError:return jsonify(ok=False,error='Enter a valid OpenRouter API key'),400
        finally:_admin_slot.release()

    @app.after_request
    def private_settings(response):
        if request.path.startswith('/api/admin/ai/'):
            response.headers['Cache-Control']='private, no-store'
        return response
