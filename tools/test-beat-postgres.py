"""Exercise Beat Bloom SQL in a disposable database only."""
import concurrent.futures,json,subprocess,sys,uuid
from decimal import Decimal
db=sys.argv[1]
def sql(q):
 return subprocess.run(['docker','exec','-i',db,'psql','-U','postgres','-Atq','-v','ON_ERROR_STOP=1'],input=q,text=True,capture_output=True,check=True).stdout.strip()
def lit(x):return 'null' if x is None else "'"+(json.dumps(x) if isinstance(x,dict) else str(x)).replace("'","''")+"'"
def rpc(name,*args,role='anon'):return json.loads(sql('set role '+role+';select public.'+name+'('+','.join(map(lit,args))+');'))
def balance(t):return Decimal(str(rpc('cc_me',t)['balance']))
suffix=uuid.uuid4().hex[:8]
h,g,o=[rpc('cc_signup','B'+name+suffix,'beat-test-1234')['token'] for name in ['Host','Guest','Third']]
for fn in ['cc_beat_verified(text,uuid,integer,jsonb)','cc_beat_duel_verified(text,uuid,integer,integer,jsonb)']:
 for role in ['anon','authenticated']:assert sql("select has_function_privilege('"+role+"','public."+fn+"','execute');")=='f'
for fn in ['cc_beat_info','cc_beat_ticket']:
 assert sql("select provolatile from pg_proc join pg_namespace n on pronamespace=n.oid where n.nspname='public' and proname="+lit(fn)+';')=='v'
for table in ['beat_sessions','beat_bests','beat_daily']:
 assert sql("select relrowsecurity from pg_class join pg_namespace n on relnamespace=n.oid where n.nspname='cc' and relname='"+table+"';")=='t'
 assert sql("select has_table_privilege('anon','cc."+table+"','select');")=='f'
for scores in [(234567,123456),(123456,234567),(333333,333333)]:
 before=[balance(t) for t in [h,g]]
 d=rpc('cc_duel_create',h,'beat-garden-groove',12.5)['duel'];id=d['id']
 assert rpc('cc_duel_finish',h,id,dict(score=1000000))['error']=='verified_replay_required'
 assert rpc('cc_beat_duel_verified',o,id,0,900000,role='service_role')['error']=='duel_missing'
 assert rpc('cc_beat_duel_verified',h,id,90000,900000,role='service_role')['error']=='bad_run'
 assert rpc('cc_beat_duel_verified',h,id,0,scores[0],role='service_role')['ok']
 listed=next(x for x in rpc('cc_duel_list',g,'beat-garden-groove')['open'] if x['id']==id)
 assert listed['host_score'] is None and listed['seed'] is None
 joined=rpc('cc_duel_join',g,id,7.25)['duel'];assert joined['game']==d['game'] and joined['host_score'] is None
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
  for r in pool.map(lambda _:rpc('cc_beat_duel_verified',g,id,0,scores[1],role='service_role'),range(3)):assert r['duel']['state']=='done'
 diff=1 if scores[0]>scores[1] else -1 if scores[0]<scores[1] else 0
 assert balance(h)==before[0]+Decimal('12.5')*diff
 assert balance(g)==before[1]-Decimal('7.25')*diff
info=rpc('cc_beat_info',h);chart=info['chart'];id=str(uuid.uuid4())
begin=rpc('cc_beat_begin',h,chart,'daily',id);assert begin['ok']
assert rpc('cc_beat_begin',h,chart,'daily',id)['id']==id
assert rpc('cc_beat_begin',g,chart,'daily',id)['error']=='bad_run'
assert rpc('cc_beat_ticket',g,id)['error']=='run_missing'
wrong=next(x for x in ['garden-chill','chrome-chill'] if x!=chart)
assert rpc('cc_beat_begin',h,wrong,'daily',str(uuid.uuid4()))['error']=='daily_changed'
result=dict(score=123456,accuracy=67.8,bestCombo=23,fullCombo=False,allPerfect=False,complete=True)
assert rpc('cc_beat_verified',h,id,90000,result,role='service_role')['error']=='bad_run'
sql("update cc.beat_sessions set started_at=clock_timestamp()-interval '100 seconds' where id="+lit(id)+';')
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 for r in pool.map(lambda _:rpc('cc_beat_verified',h,id,90000,result,role='service_role'),range(3)):assert r['result']==result
info=rpc('cc_beat_info',h);assert info['bests'][chart]['plays']==1
assert any(x['score']==123456 for x in info['leaderboard'])
assert rpc('cc_beat_info',g)['bests']=={}
# A crossing-midnight ticket keeps its original day, and cannot overwrite today's entry.
id2=str(uuid.uuid4());assert rpc('cc_beat_begin',h,chart,'practice',id2)['ok']
assert rpc('cc_beat_verified',h,id2,0,{**result,'score':0,'complete':False},role='service_role')['ok']
assert rpc('cc_beat_info',h)['bests'][chart]['plays']==1
# Completed duel achievements are recorded once, even when the response is retried.
d=rpc('cc_duel_create',g,'beat-sugar-rush',1)['duel'];did=d['id']
full={**result,'score':1000000,'fullCombo':True,'allPerfect':True,'accuracy':100}
sql("update cc.duels set host_started=clock_timestamp()-interval '100 seconds' where id="+lit(did)+';')
for _ in range(2):assert rpc('cc_beat_duel_verified',g,did,80000,1000000,full,role='service_role')['ok']
assert rpc('cc_beat_info',g)['bests']['sugar-rush']['plays']==1
# Finish after midnight: use the ticket's original day rather than the current day.
id3=str(uuid.uuid4());assert rpc('cc_beat_begin',h,chart,'daily',id3)['ok']
sql("update cc.beat_sessions set day=day-1,started_at=clock_timestamp()-interval '100 seconds' where id="+lit(id3)+';')
assert rpc('cc_beat_verified',h,id3,80000,{**result,'score':999999},role='service_role')['ok']
assert any(x['score']==123456 for x in rpc('cc_beat_info',h)['leaderboard'])
print('SQL passed: asymmetric stakes, privacy, concurrent settlement, service-only verification, wall clock, daily identity, idempotent start/finish, RLS and account-isolated records.')
# Versions have separate daily charts/rows while legacy clients keep their protocol.
newinfo=rpc('cc_beat_info_v2',h);newchart=newinfo['chart']
assert newinfo['version']==2 and newchart=='v2-'+chart
assert rpc('cc_beat_info',h)['version']==1
assert not any(x['score']==123456 for x in newinfo['leaderboard'])
id4=str(uuid.uuid4());assert rpc('cc_beat_begin',h,newchart,'daily',id4)['ok']
sql("update cc.beat_sessions set started_at=clock_timestamp()-interval '100 seconds' where id="+lit(id4)+';')
assert rpc('cc_beat_verified',h,id4,80000,{**result,'score':456789},role='service_role')['ok']
assert any(x['score']==456789 for x in rpc('cc_beat_info_v2',h)['leaderboard'])
assert any(x['score']==123456 for x in rpc('cc_beat_info',h)['leaderboard'])
assert rpc('cc_beat_info_v2',h)['bests'][newchart]['plays']==1
assert rpc('cc_duel_create',o,'beat-v2-garden-rush',1)['ok']
assert rpc('cc_duel_create',o,'beat-v3-garden-rush',1)['error']=='bad_game'
print('Versioned daily boards, independent bests, legacy clients and v2 battle routing passed.')
