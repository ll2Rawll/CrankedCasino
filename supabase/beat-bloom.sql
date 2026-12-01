begin;
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
create or replace function public.cc_duel_create(p_token text, p_game text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_p cc.players; d cc.duels; v_n integer;
begin
  if v_pid is null then return cc.err('auth'); end if;
  if p_game is null or (p_game not in ('rooster', 'flight', 'hoop', 'hoop2','pulse') and p_game !~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$') then return cc.err('bad_game'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into v_p from cc.players where id = v_pid for update;
  select count(*) into v_n from cc.duels where host_id = v_pid and state in ('hosting', 'open');
  if v_n >= 5 then return cc.err('duel_limit'); end if;
  if v_p.balance < p_bet then return cc.err('funds'); end if;
  -- Only now (the new run is certain) does an unfinished one end.
  perform cc.duel_forfeit(v_pid);
  insert into cc.duels (game, seed, state, host_id, host_bet)
    values (p_game, 1 + floor(cc.rand() * 2147483645)::bigint, 'hosting', v_pid, p_bet) returning * into d;
  perform cc.move(v_pid, -p_bet);
  return cc.duel_reply(d, v_pid);
end $$;
create or replace function cc.duel_settle(v_id uuid) returns cc.duels
language plpgsql volatile set search_path = '' as $$
declare d cc.duels; v_hp numeric; v_gp numeric; v_hn text; v_gn text; v_unit text; v_he jsonb; v_ge jsonb;
begin
  select * into d from cc.duels where id = v_id for update;
  if d.state <> 'guesting' or d.guest_score is null then return d; end if;
  if d.host_score = d.guest_score then v_hp := d.host_bet; v_gp := d.guest_bet;
  elsif d.host_score > d.guest_score then v_hp := d.host_bet * 2; v_gp := 0;
  else v_hp := 0; v_gp := d.guest_bet * 2;
  end if;
  select username into v_hn from cc.players where id = d.host_id;
  select username into v_gn from cc.players where id = d.guest_id;
  v_unit := case when d.game like 'beat-%' then ' points' else case d.game when 'rooster' then ' rows' when 'hoop' then ' points' when 'hoop2' then ' points' when 'pulse' then ' points' else ' gates' end end;
  perform 1 from cc.players where id in (d.host_id, d.guest_id) order by id for update;
  perform cc.move(d.host_id, v_hp);
  v_he := cc.record(d.host_id, case when d.game='hoop2' then 'hoop' when d.game like 'beat-%' then 'beat' else d.game end, d.host_bet, v_hp, '1v1 vs ' || v_gn || ' · ' || d.host_score || ' to ' || d.guest_score || v_unit);
  perform cc.move(d.guest_id, v_gp);
  v_ge := cc.record(d.guest_id, case when d.game='hoop2' then 'hoop' when d.game like 'beat-%' then 'beat' else d.game end, d.guest_bet, v_gp, '1v1 vs ' || v_hn || ' · ' || d.guest_score || ' to ' || d.host_score || v_unit);
  update cc.duels set state = 'done', host_pay = v_hp, guest_pay = v_gp, host_entry = v_he, guest_entry = v_ge, settled_at = clock_timestamp()
   where id = d.id returning * into d;
  return d;
end $$;
create or replace function public.cc_duel_finish(p_token text, p_id uuid, p_run jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels; v_el bigint;
begin
  if v_pid is null then return cc.err('auth'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null or v_pid not in (d.host_id, coalesce(d.guest_id, d.host_id)) then return cc.err('duel_missing'); end if;
  if d.game = 'pulse' or d.game like 'beat-%' then return cc.err('verified_replay_required'); end if;
  if d.host_id = v_pid and d.state = 'hosting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.host_started)) * 1000)::bigint;
    update cc.duels set state = 'open', host_score = cc.duel_score(d.game, d.seed, p_run, v_el), opened_at = clock_timestamp()
     where id = d.id returning * into d;
  elsif d.guest_id = v_pid and d.state = 'guesting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.guest_started)) * 1000)::bigint;
    update cc.duels set guest_score = cc.duel_score(d.game, d.seed, p_run, v_el) where id = d.id;
    d := cc.duel_settle(d.id);
  end if;
  return cc.duel_reply(d, v_pid);
end $$;
drop function if exists public.cc_beat_duel_verified(text,uuid,integer,integer);
create or replace function public.cc_beat_duel_verified(p_token text,p_id uuid,p_ms integer,p_score integer,p_result jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels; elapsed bigint; accepted boolean:=false;
begin
 if pid is null then return cc.err('auth'); end if;
 d:=cc.duel_sweep(p_id);
 if d.id is null or pid not in (d.host_id,coalesce(d.guest_id,d.host_id)) or d.game !~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$' then return cc.err('duel_missing'); end if;
 if p_ms is null or p_ms not between 0 and 90000 or p_score is null or p_score not between 0 and 1000000 then return cc.err('bad_run'); end if;
 if d.host_id=pid and d.state='hosting' then
  elapsed:=floor(extract(epoch from(clock_timestamp()-d.host_started))*1000);
  if p_ms>elapsed+1500 then return cc.err('bad_run'); end if;
  accepted:=true;
  update cc.duels set state='open',host_score=p_score,opened_at=clock_timestamp() where id=d.id returning * into d;
 elsif d.guest_id=pid and d.state='guesting' then
  elapsed:=floor(extract(epoch from(clock_timestamp()-d.guest_started))*1000);
  if p_ms>elapsed+1500 then return cc.err('bad_run'); end if;
  accepted:=true;
  update cc.duels set guest_score=p_score where id=d.id;
  d:=cc.duel_settle(d.id);
 end if;
 if accepted and coalesce((p_result->>'complete')::boolean,false) and (p_result->>'score')::integer=p_score then
  insert into cc.beat_bests(player_id,chart,score,max_combo,full_combo,all_perfect,result)
   values(pid,substring(d.game from 6),p_score,(p_result->>'bestCombo')::integer,(p_result->>'fullCombo')::boolean,(p_result->>'allPerfect')::boolean,p_result)
   on conflict(player_id,chart) do update set score=greatest(cc.beat_bests.score,excluded.score),plays=cc.beat_bests.plays+1,max_combo=greatest(cc.beat_bests.max_combo,excluded.max_combo),full_combo=cc.beat_bests.full_combo or excluded.full_combo,all_perfect=cc.beat_bests.all_perfect or excluded.all_perfect,result=case when excluded.score>cc.beat_bests.score then excluded.result else cc.beat_bests.result end,updated_at=clock_timestamp();
 end if;
 return cc.duel_reply(d,pid);
end $$;
revoke all on function public.cc_beat_duel_verified(text,uuid,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.cc_beat_duel_verified(text,uuid,integer,integer,jsonb) to service_role;

create table if not exists cc.beat_sessions(
 id uuid primary key, player_id uuid not null references cc.players(id) on delete cascade,
 chart text not null check(chart ~ '^(garden|chrome|sugar)-(chill|groove|rush)$'),
 kind text not null check(kind in('practice','daily')), day date not null,
 started_at timestamptz not null default clock_timestamp(), finished_at timestamptz, result jsonb
);
alter table cc.beat_sessions enable row level security;
revoke all on cc.beat_sessions from public,anon,authenticated;
create index if not exists beat_sessions_owner_time on cc.beat_sessions(player_id,started_at desc);
create table if not exists cc.beat_bests(
 player_id uuid not null references cc.players(id) on delete cascade, chart text not null,
 score integer not null check(score between 0 and 1000000), plays integer not null default 1,
 max_combo integer not null default 0, full_combo boolean not null default false, all_perfect boolean not null default false,
 result jsonb not null, updated_at timestamptz not null default clock_timestamp(), primary key(player_id,chart)
);
alter table cc.beat_bests enable row level security;
revoke all on cc.beat_bests from public,anon,authenticated;
create table if not exists cc.beat_daily(
 day date not null,player_id uuid not null references cc.players(id) on delete cascade,chart text not null,
 score integer not null check(score between 0 and 1000000), result jsonb not null,updated_at timestamptz not null default clock_timestamp(), primary key(day,player_id)
);
alter table cc.beat_daily enable row level security;
revoke all on cc.beat_daily from public,anon,authenticated;
create index if not exists beat_daily_ranking on cc.beat_daily(day,score desc,updated_at);
create or replace function cc.beat_chart_for_day(day date) returns text language sql immutable set search_path='' as $$
 select (array['garden','chrome','sugar'])[1+(((day-date '1970-01-01')%3+3)%3)] || '-' ||
 (array['chill','groove','rush'])[1+(((floor((day-date '1970-01-01')::numeric/3)::integer)%3+3)%3)]
$$;
create or replace function public.cc_beat_info(p_token text default null) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); today date:=(clock_timestamp() at time zone 'UTC')::date; bests jsonb; ranks jsonb;
begin
 select coalesce(jsonb_object_agg(chart,jsonb_build_object('score',score,'plays',plays,'maxCombo',max_combo,'fullCombo',full_combo,'allPerfect',all_perfect)),'{}') into bests from cc.beat_bests where player_id=pid;
 select coalesce(jsonb_agg(row),'[]') into ranks from (
  select p.username,d.score,round((d.result->>'accuracy')::numeric,2) as accuracy from cc.beat_daily d join cc.players p on p.id=d.player_id
  where d.day=today order by d.score desc,d.updated_at,p.username limit 20
 ) row;
 return jsonb_build_object('ok',true,'version',1,'day',today,'chart',cc.beat_chart_for_day(today),'bests',bests,'leaderboard',ranks);
end $$;
revoke all on function public.cc_beat_info(text) from public;
grant execute on function public.cc_beat_info(text) to anon,authenticated;
create or replace function public.cc_beat_begin(p_token text,p_chart text,p_kind text,p_request_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); today date:=(clock_timestamp() at time zone 'UTC')::date; s cc.beat_sessions; amount integer;
begin
 if pid is null then return cc.err('auth'); end if;
 if p_request_id is null or p_chart is null or p_chart !~ '^(garden|chrome|sugar)-(chill|groove|rush)$' or p_kind is null or p_kind not in('practice','daily') then return cc.err('bad_run'); end if;
 perform 1 from cc.players where id=pid for update;
 select * into s from cc.beat_sessions where id=p_request_id;
 if s.id is not null then
  if s.player_id<>pid or s.chart<>p_chart or s.kind<>p_kind then return cc.err('bad_run'); end if;
  return jsonb_build_object('ok',true,'id',s.id,'day',s.day,'chart',s.chart,'result',s.result);
 end if;
 if p_kind='daily' and p_chart<>cc.beat_chart_for_day(today) then return cc.err('daily_changed'); end if;
 select count(*) into amount from cc.beat_sessions where player_id=pid and started_at>clock_timestamp()-interval '1 minute';
 if amount>=8 then return cc.err('rate_limit'); end if;
 delete from cc.beat_sessions where player_id=pid and started_at<clock_timestamp()-interval '7 days';
 insert into cc.beat_sessions(id,player_id,chart,kind,day) values(p_request_id,pid,p_chart,p_kind,today) returning * into s;
 return jsonb_build_object('ok',true,'id',s.id,'day',s.day,'chart',s.chart);
end $$;
revoke all on function public.cc_beat_begin(text,text,text,uuid) from public;
grant execute on function public.cc_beat_begin(text,text,text,uuid) to anon,authenticated;
create or replace function public.cc_beat_ticket(p_token text,p_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.beat_sessions;
begin
 if pid is null then return cc.err('auth'); end if;
 select * into s from cc.beat_sessions where id=p_id and player_id=pid;
 if s.id is null then return cc.err('run_missing'); end if;
 return jsonb_build_object('ok',true,'id',s.id,'chart',s.chart,'kind',s.kind,'result',s.result,'elapsed',floor(extract(epoch from(clock_timestamp()-s.started_at))*1000));
end $$;
revoke all on function public.cc_beat_ticket(text,uuid) from public;
grant execute on function public.cc_beat_ticket(text,uuid) to anon,authenticated;
create or replace function public.cc_beat_verified(p_token text,p_id uuid,p_ms integer,p_result jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.beat_sessions; points integer; elapsed bigint;
begin
 if pid is null then return cc.err('auth'); end if;
 select * into s from cc.beat_sessions where id=p_id and player_id=pid for update;
 if s.id is null then return cc.err('run_missing'); end if;
 if s.finished_at is not null then return jsonb_build_object('ok',true,'result',s.result); end if;
 points:=(p_result->>'score')::integer;
 elapsed:=floor(extract(epoch from(clock_timestamp()-s.started_at))*1000);
 if p_ms is null or p_ms not between 0 and 90000 or p_ms>elapsed+1500 or points is null or points not between 0 and 1000000 then return cc.err('bad_run'); end if;
 update cc.beat_sessions set result=p_result,finished_at=clock_timestamp() where id=s.id;
 if (p_result->>'complete')::boolean then
  insert into cc.beat_bests(player_id,chart,score,max_combo,full_combo,all_perfect,result)
   values(pid,s.chart,points,(p_result->>'bestCombo')::integer,(p_result->>'fullCombo')::boolean,(p_result->>'allPerfect')::boolean,p_result)
   on conflict(player_id,chart) do update set score=greatest(cc.beat_bests.score,excluded.score),plays=cc.beat_bests.plays+1,max_combo=greatest(cc.beat_bests.max_combo,excluded.max_combo),full_combo=cc.beat_bests.full_combo or excluded.full_combo,all_perfect=cc.beat_bests.all_perfect or excluded.all_perfect,result=case when excluded.score>cc.beat_bests.score then excluded.result else cc.beat_bests.result end,updated_at=clock_timestamp();
  if s.kind='daily' then
   insert into cc.beat_daily(day,player_id,chart,score,result) values(s.day,pid,s.chart,points,p_result)
    on conflict(day,player_id) do update set score=excluded.score,result=excluded.result,updated_at=clock_timestamp() where excluded.score>cc.beat_daily.score;
  end if;
 end if;
 return jsonb_build_object('ok',true,'result',p_result);
end $$;
revoke all on function public.cc_beat_verified(text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.cc_beat_verified(text,uuid,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
