-- Blitz and Streak v1. Virtual chips; authoritative replay, immutable entry terms.
-- Apply after schema.sql (including Hoop v2 and Pulse Cut). Existing games are untouched.
begin;
create table if not exists cc.solo_offers (
  player_id uuid not null references cc.players(id) on delete cascade,
  game text not null check(game in ('pulse','hoop','flight','rooster','chaos')),
  kind text not null check(kind in ('blitz','streak')),
  id uuid not null unique default extensions.gen_random_uuid(),
  terms jsonb not null,
  expires_at timestamptz not null,
  primary key(player_id,game,kind)
);
create table if not exists cc.solo_series (
  id uuid primary key,
  player_id uuid not null references cc.players(id) on delete cascade,
  game text not null check(game in ('pulse','hoop','flight','rooster','chaos')),
  kind text not null check(kind in ('blitz','streak')),
  bet numeric not null check(bet>0),
  terms jsonb not null,
  state text not null default 'ready' check(state in ('ready','playing','won','lost','paid','cancelled')),
  round_index integer not null default 0,
  payout numeric not null default 0,
  entry jsonb,
  created_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz
);
create unique index if not exists solo_one_active on cc.solo_series(player_id,game) where state in ('ready','playing');
create index if not exists solo_player_history on cc.solo_series(player_id,created_at desc);
create table if not exists cc.solo_rounds (
  series_id uuid not null references cc.solo_series(id) on delete cascade,
  number integer not null,
  player_id uuid not null references cc.players(id) on delete cascade,
  game text not null,
  seed bigint not null,
  started_at timestamptz not null default clock_timestamp(),
  score integer,
  completed_at timestamptz,
  primary key(series_id,number)
);
create index if not exists solo_round_history on cc.solo_rounds(player_id,game,completed_at desc);
alter table cc.solo_offers enable row level security;
alter table cc.solo_series enable row level security;
alter table cc.solo_rounds enable row level security;
revoke all on cc.solo_offers,cc.solo_series,cc.solo_rounds from public,anon,authenticated;

-- Linear score-to-return curve, floored to cents, capped at the displayed maximum.
create or replace function cc.solo_return(v_terms jsonb,v_score integer,v_bet numeric) returns numeric
language plpgsql immutable set search_path='' as $$
declare t jsonb; x integer:=0; y numeric:=0; nx integer; ny numeric;
begin
  if v_score<=0 then return 0; end if;
  for t in select value from jsonb_array_elements(v_terms->'ladder') loop
    nx:=(t->>'score')::integer; ny:=(t->>'mult')::numeric;
    if v_score<=nx then return floor(v_bet*(y+(ny-y)*(v_score-x)/(nx-x))*100)/100; end if;
    x:=nx; y:=ny;
  end loop;
  return floor(v_bet*y*100)/100;
end $$;

create or replace function cc.solo_reply(v_id uuid,v_pid uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare s cc.solo_series; p cc.players; rounds jsonb; r cc.solo_rounds;
begin
  select * into s from cc.solo_series where id=v_id and player_id=v_pid;
  if s.id is null then return cc.err('solo_missing'); end if;
  select * into p from cc.players where id=v_pid;
  select coalesce(jsonb_agg(jsonb_build_object('number',number,'score',score) order by number),'[]'::jsonb) into rounds
    from cc.solo_rounds where series_id=s.id;
  select * into r from cc.solo_rounds where series_id=s.id and number=s.round_index;
  return jsonb_build_object('ok',true,'balance',p.balance,'seq',p.seq,'series',jsonb_build_object(
    'id',s.id,'game',s.game,'kind',s.kind,'bet',s.bet,'terms',s.terms,'state',s.state,
    'round',s.round_index,'rounds',rounds,'payout',s.payout,'entry',s.entry,
    'seed',case when s.state='playing' then r.seed else null end,
    'started',case when s.state='playing' then floor(extract(epoch from r.started_at)*1000) else null end));
end $$;

create or replace function public.cc_solo_lobby(p_token text,p_game text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); k text; baseline integer; ref integer; samples integer; v_terms jsonb; active_id uuid; offers jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_game is null or p_game not in ('pulse','hoop','flight','rooster','chaos') then return cc.err('bad_game'); end if;
  perform 1 from cc.players where id=pid for update;
  baseline:=case p_game when 'chaos' then 200 when 'pulse' then 600 when 'hoop' then 10 when 'flight' then 10 else 20 end;
  -- Only this mode's last 20 positive, server-verified scores influence future offers.
  select greatest(baseline,coalesce(ceil(percentile_cont(.75) within group(order by score))::integer,baseline)),count(*)
    into ref,samples from (select score from cc.solo_rounds where player_id=pid and game=p_game and score>0 order by completed_at desc limit 20) q;
  foreach k in array array['blitz','streak'] loop
    v_terms:=jsonb_build_object('version',1,'physics',case when p_game='hoop' then 2 else 1 end,'reference',ref,'samples',samples,
      'rounds',case when k='blitz' then 1 else 3 end,'maxMult',3,
      'targets',case when k='streak' then jsonb_build_array(ceil(ref*.60),ceil(ref*.75),ceil(ref*.90)) else '[]'::jsonb end,
      'ladder',case when k='blitz' then jsonb_build_array(
        jsonb_build_object('score',ceil(ref*.35),'mult',.5),jsonb_build_object('score',ceil(ref*.65),'mult',1),
        jsonb_build_object('score',ref,'mult',2),jsonb_build_object('score',ceil(ref*1.35),'mult',3)) else '[]'::jsonb end);
    insert into cc.solo_offers(player_id,game,kind,terms,expires_at) values(pid,p_game,k,v_terms,clock_timestamp()+interval '10 minutes')
    on conflict(player_id,game,kind) do update set id=extensions.gen_random_uuid(),terms=excluded.terms,expires_at=excluded.expires_at
      where cc.solo_offers.expires_at<clock_timestamp();
  end loop;
  select jsonb_object_agg(kind,jsonb_build_object('id',id,'kind',kind,'terms',terms,'expires',floor(extract(epoch from expires_at)*1000))) into offers
    from cc.solo_offers where player_id=pid and game=p_game;
  select id into active_id from cc.solo_series where player_id=pid and game=p_game and state in ('ready','playing');
  return jsonb_build_object('ok',true,'offers',offers,'active',case when active_id is null then null else cc.solo_reply(active_id,pid)->'series' end);
end $$;

create or replace function public.cc_solo_enter(p_token text,p_offer uuid,p_bet numeric,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); p cc.players; o cc.solo_offers; existing cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id=pid for update;
  select * into existing from cc.solo_series where id=p_id;
  if existing.id is not null then
    if existing.player_id<>pid then return cc.err('solo_missing'); end if;
    return cc.solo_reply(existing.id,pid);
  end if;
  select * into o from cc.solo_offers where id=p_offer and player_id=pid;
  if o.id is null or o.expires_at<clock_timestamp() then return cc.err('offer_expired'); end if;
  if exists(select 1 from cc.solo_series where player_id=pid and game=o.game and state in ('ready','playing')) then return cc.err('solo_active'); end if;
  if p.balance<p_bet then return cc.err('funds'); end if;
  insert into cc.solo_series(id,player_id,game,kind,bet,terms) values(p_id,pid,o.game,o.kind,p_bet,o.terms);
  perform cc.move(pid,-p_bet);
  delete from cc.solo_offers where player_id=pid and game=o.game;
  return cc.solo_reply(p_id,pid);
end $$;

create or replace function public.cc_solo_get(p_token text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token);
begin
  if pid is null then return cc.err('auth'); end if;
  return cc.solo_reply(p_id,pid);
end $$;

create or replace function public.cc_solo_next(p_token text,p_id uuid,p_round integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  if p_round is null or p_round<1 then return cc.err('bad_round'); end if;
  -- A retried request never creates the following round, even after the original is settled.
  if p_round<=s.round_index then return cc.solo_reply(s.id,pid); end if;
  if s.state<>'ready' or p_round<>s.round_index+1 or p_round>(s.terms->>'rounds')::integer then return cc.err('bad_round'); end if;
  insert into cc.solo_rounds(series_id,number,player_id,game,seed)
    values(s.id,p_round,pid,s.game,1+floor(cc.rand()*2147483645)::bigint);
  update cc.solo_series set state='playing',round_index=p_round where id=s.id;
  return cc.solo_reply(s.id,pid);
end $$;

-- Caller holds the player lock. Only verified or explicitly forfeited scores reach this helper.
create or replace function cc.solo_settle(v_id uuid,v_round integer,v_score integer) returns void
language plpgsql volatile set search_path='' as $$
declare s cc.solo_series; pay numeric:=0; next_state text; e jsonb; target integer;
begin
  select * into s from cc.solo_series where id=v_id for update;
  if s.state<>'playing' or s.round_index<>v_round or exists(select 1 from cc.solo_rounds where series_id=v_id and number=v_round and score is not null) then return; end if;
  update cc.solo_rounds set score=v_score,completed_at=clock_timestamp() where series_id=v_id and number=v_round;
  if s.kind='blitz' then
    pay:=cc.solo_return(s.terms,v_score,s.bet); next_state:='paid';
  else
    target:=(s.terms->'targets'->>(v_round-1))::integer;
    if v_score<target then next_state:='lost';
    elsif v_round<(s.terms->>'rounds')::integer then next_state:='ready';
    else next_state:='won'; pay:=s.bet*(s.terms->>'maxMult')::numeric;
    end if;
  end if;
  if next_state<>'ready' then
    perform cc.move(s.player_id,pay);
    e:=cc.record(s.player_id,s.game,s.bet,pay,initcap(s.kind)||' · '||case when s.kind='blitz' then v_score||' points' else v_round||' / '||(s.terms->>'rounds')||' rounds · '||next_state end);
  end if;
  update cc.solo_series set state=next_state,payout=pay,entry=e,settled_at=case when next_state='ready' then null else clock_timestamp() end where id=s.id;
end $$;

-- Strict replay envelope validation before the existing deterministic physics verifier.
create or replace function cc.solo_score(v_game text,v_seed bigint,v_run jsonb,v_elapsed bigint) returns integer
language plpgsql immutable set search_path='' as $$
declare a jsonb; n integer; prev integer:=-1; t integer; d integer; ending integer; result jsonb;
begin
  if v_run is null or jsonb_typeof(v_run)<>'object' or octet_length(v_run::text)>800000 then return null; end if;
  if v_game='hoop' then
    result:=cc.hs_replay_rules(v_seed,v_run,v_elapsed,2);
    return (result->>'score')::integer;
  elsif v_game='flight' then
    if jsonb_typeof(v_run->'frames') is distinct from 'number' or (v_run->>'frames') !~ '^(0|[1-9][0-9]*)$'
      or jsonb_typeof(v_run->'start') is distinct from 'number' or (v_run->>'start') !~ '^-?[0-9]+$'
      or jsonb_typeof(v_run->'flaps') is distinct from 'array' then return null; end if;
    n:=(v_run->>'frames')::integer;
    if n not between 0 and 18000 or n::bigint*1000>(v_elapsed+2000)*30 or (v_run->>'start')::integer not between -8 and 8 or jsonb_array_length(v_run->'flaps')>n then return null; end if;
    for a in select value from jsonb_array_elements(v_run->'flaps') loop
      if jsonb_typeof(a)<>'number' or (a#>>'{}') !~ '^(0|[1-9][0-9]*)$' then return null; end if;
      t:=(a#>>'{}')::integer;
      if t<=prev or t>=n then return null; end if;
      prev:=t;
    end loop;
  elsif v_game='rooster' then
    if jsonb_typeof(v_run->'end_ms') is distinct from 'number' or (v_run->>'end_ms') !~ '^(0|[1-9][0-9]*)$'
      or jsonb_typeof(v_run->'moves') is distinct from 'array' then return null; end if;
    ending:=(v_run->>'end_ms')::integer;
    if ending not between 0 and 600000 or ending>v_elapsed+2000 or jsonb_array_length(v_run->'moves')>6000 then return null; end if;
    for a in select value from jsonb_array_elements(v_run->'moves') loop
      if jsonb_typeof(a)<>'array' or jsonb_array_length(a)<>2 or jsonb_typeof(a->0)<>'number' or jsonb_typeof(a->1)<>'number'
        or (a->>0) !~ '^(0|[1-9][0-9]*)$' or (a->>1) !~ '^[0-3]$' then return null; end if;
      t:=(a->>0)::integer;d:=(a->>1)::integer;
      if t<prev or t>ending then return null; end if;
      prev:=t;
    end loop;
  else return null;
  end if;
  return cc.duel_score(v_game,v_seed,v_run,v_elapsed);
exception when numeric_value_out_of_range or invalid_text_representation then return null;
end $$;

create or replace function public.cc_solo_finish(p_token text,p_id uuid,p_round integer,p_run jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series; r cc.solo_rounds; elapsed bigint; score integer;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  select * into r from cc.solo_rounds where series_id=s.id and number=p_round;
  if r.series_id is null then return cc.err('bad_round'); end if;
  if r.score is not null or s.state<>'playing' then return cc.solo_reply(s.id,pid); end if;
  if s.game in('pulse','chaos') then return cc.err('verified_replay_required'); end if;
  elapsed:=floor(extract(epoch from(clock_timestamp()-r.started_at))*1000)::bigint;
  if elapsed>86400000 then score:=0; else score:=cc.solo_score(s.game,r.seed,p_run,elapsed); end if;
  if score is null then return cc.err('bad_run'); end if;
  perform cc.solo_settle(s.id,p_round,score);
  return cc.solo_reply(s.id,pid);
end $$;

create or replace function public.cc_solo_pulse_verified(p_token text,p_id uuid,p_round integer,p_ticks integer,p_score integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series; r cc.solo_rounds; elapsed bigint;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  select * into r from cc.solo_rounds where series_id=s.id and number=p_round;
  if s.game<>'pulse' or r.series_id is null then return cc.err('bad_round'); end if;
  if r.score is not null or s.state<>'playing' then return cc.solo_reply(s.id,pid); end if;
  elapsed:=floor(extract(epoch from(clock_timestamp()-r.started_at))*1000)::bigint;
  if p_ticks is null or p_ticks not between 0 and 10800 or p_score is null or p_score not between 0 and 200000 or p_ticks::bigint*1000>(elapsed+1500)*60 then return cc.err('bad_run'); end if;
  perform cc.solo_settle(s.id,p_round,case when elapsed>86400000 then 0 else p_score end);
  return cc.solo_reply(s.id,pid);
end $$;

-- Explicit cancellation: refund an entry with no started round; otherwise forfeit the series.
create or replace function public.cc_solo_cancel(p_token text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series; pay numeric; e jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  if s.state not in ('ready','playing') then return cc.solo_reply(s.id,pid); end if;
  pay:=case when s.round_index=0 then s.bet else 0 end;
  perform cc.move(pid,pay);
  if s.round_index>0 then
    update cc.solo_rounds set score=0,completed_at=clock_timestamp() where series_id=s.id and score is null;
    e:=cc.record(pid,s.game,s.bet,0,initcap(s.kind)||' · forfeited');
  end if;
  update cc.solo_series set state='cancelled',payout=pay,entry=e,settled_at=clock_timestamp() where id=s.id;
  return cc.solo_reply(s.id,pid);
end $$;

revoke all on function cc.solo_return(jsonb,integer,numeric),cc.solo_reply(uuid,uuid),cc.solo_settle(uuid,integer,integer),cc.solo_score(text,bigint,jsonb,bigint) from public,anon,authenticated;
revoke all on function public.cc_solo_lobby(text,text),public.cc_solo_enter(text,uuid,numeric,uuid),public.cc_solo_get(text,uuid),public.cc_solo_next(text,uuid,integer),public.cc_solo_finish(text,uuid,integer,jsonb),public.cc_solo_cancel(text,uuid) from public;
grant execute on function public.cc_solo_lobby(text,text),public.cc_solo_enter(text,uuid,numeric,uuid),public.cc_solo_get(text,uuid),public.cc_solo_next(text,uuid,integer),public.cc_solo_finish(text,uuid,integer,jsonb),public.cc_solo_cancel(text,uuid) to anon,authenticated;
revoke all on function public.cc_solo_pulse_verified(text,uuid,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.cc_solo_pulse_verified(text,uuid,integer,integer,integer) to service_role;
notify pgrst,'reload schema';
commit;

create or replace function public.cc_solo_chaos_verified(p_token text,p_id uuid,p_round integer,p_ticks integer,p_score integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series; r cc.solo_rounds; elapsed bigint;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  select * into r from cc.solo_rounds where series_id=s.id and number=p_round;
  if s.game<>'chaos' or r.series_id is null then return cc.err('bad_round'); end if;
  if r.score is not null or s.state<>'playing' then return cc.solo_reply(s.id,pid); end if;
  elapsed:=floor(extract(epoch from(clock_timestamp()-r.started_at))*1000)::bigint;
  if p_ticks is null or p_ticks not between 0 and 21600 or p_score is null or p_score not between 0 and 86400 or p_ticks::bigint*1000>(elapsed+1500)*120 then return cc.err('bad_run'); end if;
  perform cc.solo_settle(s.id,p_round,case when elapsed>86400000 then 0 else p_score end);
  return cc.solo_reply(s.id,pid);
end $$;
revoke all on function public.cc_solo_chaos_verified(text,uuid,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.cc_solo_chaos_verified(text,uuid,integer,integer,integer) to service_role;
