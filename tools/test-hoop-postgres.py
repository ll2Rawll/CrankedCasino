"""Hoop multiplayer/replay regression tests. Run ONLY on a disposable DB.
python tools/test-hoop-postgres.py CONTAINER
"""
import json,os,subprocess,sys,tempfile,time,uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

container=sys.argv[1]
def sql(query):
    return subprocess.run(['docker','exec','-i',container,'psql','-U','postgres','-Atq','-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True,check=True).stdout.strip()
def quote(value):
    if value is None:return 'NULL'
    if isinstance(value,(dict,list)):value=json.dumps(value)
    return "'"+str(value).replace("'","''")+"'"
def rpc(name,*args):return json.loads(sql('set role anon; select public.'+name+'('+','.join(map(quote,args))+');'))
def balance(token):return Decimal(str(rpc('cc_me',token)['balance']))

with tempfile.NamedTemporaryFile(suffix='.json') as fixture_file:
    subprocess.run(['node','tools/test-hoop-course.mjs'],env={**os.environ,'FIXTURES':fixture_file.name},check=True)
    fixtures=json.load(open(fixture_file.name))
times=[]
for f in fixtures:
    start=time.monotonic()
    r=json.loads(sql('select cc.hs_replay_rules('+str(f['seed'])+','+quote(f['run'])+',1000000,'+str(f['run']['version'])+');'))
    times.append(time.monotonic()-start)
    assert r==f['expected'],(f['seed'],r,f['expected'])
assert rpc('cc_hoop_info')=={'ok':True,'version':1,'versions':[1,2]}
assert sql("select has_function_privilege('anon','cc.hs_replay(bigint,jsonb,bigint)','execute');")=='f'
assert sql("select has_schema_privilege('anon','cc','usage');")=='f'
bad=[None,{}, {'version':2,'frames':0,'taps':[]},{'version':1,'frames':'1','taps':[0]},
     {'version':1,'frames':1.5,'taps':[0]},{'version':1,'frames':2,'taps':[0,0]},
     {'version':1,'frames':2,'taps':[0,.5]},{'version':1,'frames':2,'taps':[1]},
     {'version':1,'frames':72001,'taps':[]},{'version':1,'frames':1,'taps':[2]},
     {'version':1,'frames':1,'taps':['0']},{'version':1,'frames':10**40,'taps':[]}]
for run in bad:assert sql('select cc.hs_replay(1,'+quote(run)+',1000000) is null;')=='t',run
assert sql("select cc.hs_replay(1,'{\"version\":1,\"frames\":1000,\"taps\":[0]}',0) is null;")=='t'
suffix=uuid.uuid4().hex[:6]
accounts=[rpc('cc_signup',name+suffix,'hoop-testing-123') for name in ['HoopHost','HoopGuest','HoopThird']]
assert all(a['ok'] for a in accounts),accounts
host,guest,third=[a['token'] for a in accounts]
empty={'version':1,'frames':0,'taps':[]}
assert rpc('cc_duel_create','invalid','hoop',10)['error']=='auth'
for wager in ['0','-1','.001','NaN','Infinity']:
    assert rpc('cc_duel_create',host,'hoop',wager)['error']=='bad_bet'
f=fixtures[7]  # version 2

def recorded_run(token,duel_id,seat):
    # Time and seed are fixtures ONLY in this disposable local database.
    sql('update cc.duels set seed='+str(f['seed'])+','+seat+"_started=clock_timestamp()-interval '100 seconds' where id="+quote(duel_id)+';')
    return rpc('cc_duel_finish',token,duel_id,f['run'])

assert sql("select has_function_privilege('anon','cc.hs_replay_rules(bigint,jsonb,bigint,integer)','execute');")=='f'
assert sql("select cc.duel_score('hoop',"+str(f['seed'])+','+quote(f['run'])+',1000000);')=='0'
for host_wins in [True,False]:
    before=[balance(t) for t in [host,guest]]
    d=rpc('cc_duel_create',host,'hoop2','12.50')['duel'];did=d['id']
    assert balance(host)==before[0]-Decimal('12.50')
    if host_wins:recorded_run(host,did,'host')
    else:rpc('cc_duel_finish',host,did,empty)
    assert did not in [x['id'] for x in rpc('cc_duel_list',guest,'hoop')['open']]
    public=next(x for x in rpc('cc_duel_list',guest,'hoop2')['open'] if x['id']==did)
    assert public['seed'] is None and public['host_score'] is None
    assert rpc('cc_duel_finish',third,did,empty)['error']=='duel_missing'
    joined=rpc('cc_duel_join',guest,did,'7.25');assert joined['ok']
    assert joined['duel']['host_score'] is None
    assert rpc('cc_duel_join',guest,did,'99.99')['duel']['guest_bet']==7.25
    if not host_wins:recorded_run(guest,did,'guest')
    else:rpc('cc_duel_finish',guest,did,empty)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda _:rpc('cc_duel_finish',guest,did,empty),range(4)))
    assert balance(host)==before[0]+(Decimal('12.50') if host_wins else Decimal('-12.50'))
    assert balance(guest)==before[1]+(Decimal('-7.25') if host_wins else Decimal('7.25'))
    settled=rpc('cc_duel_get',host,did)['duel'];assert settled['state']=='done'
    assert 'points' in settled['entry']['info'] if 'info' in settled['entry'] else True

# Concurrent accept: exactly one challenger wins the seat, and zero-score ties refund.
before={t:balance(t) for t in [host,guest,third]}
did=rpc('cc_duel_create',host,'hoop',10)['duel']['id'];rpc('cc_duel_finish',host,did,empty)
with ThreadPoolExecutor(max_workers=2) as pool:
    joined=list(pool.map(lambda t:rpc('cc_duel_join',t,did,20),[guest,third]))
assert sum(r['ok'] for r in joined)==1
winner=guest if joined[0]['ok'] else third
rpc('cc_duel_finish',winner,did,empty)
assert all(balance(t)==before[t] for t in before)
did=rpc('cc_duel_create',host,'hoop',15)['duel']['id'];rpc('cc_duel_finish',host,did,empty)
sql('update cc.duels set opened_at=clock_timestamp()-interval \'25 hours\' where id='+quote(did)+';')
assert rpc('cc_duel_get',host,did)['duel']['state']=='expired'
assert balance(host)==before[host]
assert rpc('cc_duel_get',host,did)['duel']['state']=='expired'
print('Hoop Postgres: 100 complete parity replays, malformed input, auth, hidden scores, custom stakes, winner/tie/expiry, concurrent accept and duplicate finish passed.')
print('Replay p95 including docker/psql overhead:',round(sorted(times)[94]*1000),'ms')
