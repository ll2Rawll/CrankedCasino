"""Run against a disposable casino database with pulse-cut.sql applied."""
import concurrent.futures, json, subprocess, sys, uuid
from decimal import Decimal
container = sys.argv[1]
def sql(query):
    return subprocess.run(['docker','exec','-i',container,'psql','-U','postgres','-Atq','-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True,check=True).stdout.strip()
def literal(v):
    if isinstance(v,dict): v=json.dumps(v)
    return "'"+str(v).replace("'","''")+"'"
def rpc(name,*args,role='anon'):
    return json.loads(sql('set role '+role+'; select public.'+name+'('+','.join(map(literal,args))+');'))
def balance(token):return Decimal(str(rpc('cc_me',token)['balance']))
def verified(t,id,score,ticks=0):return rpc('cc_pulse_verified_finish',t,id,ticks,score,role='service_role')
def require(x):assert x['ok'],x;return x['duel']
roles=['Host','Guest','Third'];suffix=uuid.uuid4().hex[:8]
host,guest,third=[rpc('cc_signup','Cut'+r+suffix,'pulse-test-1234')['token'] for r in roles]
assert sql("select has_function_privilege('anon','public.cc_pulse_verified_finish(text,uuid,integer,integer)','execute');")=='f'
assert sql("select has_function_privilege('authenticated','public.cc_pulse_verified_finish(text,uuid,integer,integer)','execute');")=='f'
for scores in [(19,8),(8,19),(19,19)]:
    before=[balance(t) for t in [host,guest]]
    d=require(rpc('cc_duel_create',host,'pulse',12.5));id=d['id']
    assert rpc('cc_duel_finish',host,id,dict(score=999))['error']=='verified_replay_required'
    assert verified(third,id,9000)['error']=='duel_missing'
    assert verified(host,id,10,10000)['error']=='bad_run'
    require(verified(host,id,scores[0]));require(verified(host,id,scores[0]))
    listed=next(x for x in rpc('cc_duel_list',guest,'pulse')['open'] if x['id']==id)
    assert listed['host_score'] is None and listed['seed'] is None
    opponent=require(rpc('cc_duel_join',guest,id,7.25))
    assert d['seed']==opponent['seed'] and opponent['host_score'] is None
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for reply in pool.map(lambda _:verified(guest,id,scores[1]),range(3)):
            assert require(reply)['state']=='done'
    diff=1 if scores[0]>scores[1] else -1 if scores[1]>scores[0] else 0
    assert balance(host)==before[0]+Decimal('12.5')*diff
    assert balance(guest)==before[1]-Decimal('7.25')*diff
print('Two-seat custom stakes, score privacy, verifier permissions, server clock, wins, ties and concurrent repeat settlement passed.')
