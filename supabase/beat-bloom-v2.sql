-- Keep v1 games playable while the new soundtrack uses independent charts and rankings.
begin;
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
alter table cc.beat_sessions drop constraint if exists beat_sessions_chart_check;
alter table cc.beat_sessions add constraint beat_sessions_chart_check check(chart ~ '^(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
alter table cc.beat_daily drop constraint if exists beat_daily_pkey;
alter table cc.beat_daily add primary key(day,chart,player_id);
drop index if exists cc.beat_daily_ranking;
create index if not exists beat_daily_chart_ranking on cc.beat_daily(day,chart,score desc,updated_at);
create or replace function cc.beat_chart_for_day_v2(day date) returns text language sql immutable set search_path='' as $$
 select 'v2-' || cc.beat_chart_for_day(day)
$$;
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
create or replace function public.cc_beat_info(p_token text default null) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); today date:=(clock_timestamp() at time zone 'UTC')::date; bests jsonb; ranks jsonb;
begin
 select coalesce(jsonb_object_agg(chart,jsonb_build_object('score',score,'plays',plays,'maxCombo',max_combo,'fullCombo',full_combo,'allPerfect',all_perfect)),'{}') into bests from cc.beat_bests where player_id=pid;
 select coalesce(jsonb_agg(row),'[]') into ranks from (
  select p.username,d.score,round((d.result->>'accuracy')::numeric,2) as accuracy from cc.beat_daily d join cc.players p on p.id=d.player_id
  where d.day=today and d.chart=cc.beat_chart_for_day(today) order by d.score desc,d.updated_at,p.username limit 20
 ) row;
 return jsonb_build_object('ok',true,'version',1,'day',today,'chart',cc.beat_chart_for_day(today),'bests',bests,'leaderboard',ranks);
end $$;
create or replace function public.cc_beat_begin(p_token text,p_chart text,p_kind text,p_request_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); today date:=(clock_timestamp() at time zone 'UTC')::date; s cc.beat_sessions; amount integer;
begin
 if pid is null then return cc.err('auth'); end if;
 if p_request_id is null or p_chart is null or p_chart !~ '^(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$' or p_kind is null or p_kind not in('practice','daily') then return cc.err('bad_run'); end if;
 perform 1 from cc.players where id=pid for update;
 select * into s from cc.beat_sessions where id=p_request_id;
 if s.id is not null then
  if s.player_id<>pid or s.chart<>p_chart or s.kind<>p_kind then return cc.err('bad_run'); end if;
  return jsonb_build_object('ok',true,'id',s.id,'day',s.day,'chart',s.chart,'result',s.result);
 end if;
 if p_kind='daily' and p_chart<>(case when p_chart like 'v2-%' then cc.beat_chart_for_day_v2(today) else cc.beat_chart_for_day(today) end) then return cc.err('daily_changed'); end if;
 select count(*) into amount from cc.beat_sessions where player_id=pid and started_at>clock_timestamp()-interval '1 minute';
 if amount>=8 then return cc.err('rate_limit'); end if;
 delete from cc.beat_sessions where player_id=pid and started_at<clock_timestamp()-interval '7 days';
 insert into cc.beat_sessions(id,player_id,chart,kind,day) values(p_request_id,pid,p_chart,p_kind,today) returning * into s;
 return jsonb_build_object('ok',true,'id',s.id,'day',s.day,'chart',s.chart);
end $$;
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
    on conflict(day,chart,player_id) do update set score=excluded.score,result=excluded.result,updated_at=clock_timestamp() where excluded.score>cc.beat_daily.score;
  end if;
 end if;
 return jsonb_build_object('ok',true,'result',p_result);
end $$;
create or replace function public.cc_beat_info_v2(p_token text default null) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); today date:=(clock_timestamp() at time zone 'UTC')::date; bests jsonb; ranks jsonb;
begin
 select coalesce(jsonb_object_agg(chart,jsonb_build_object('score',score,'plays',plays,'maxCombo',max_combo,'fullCombo',full_combo,'allPerfect',all_perfect)),'{}') into bests from cc.beat_bests where player_id=pid;
 select coalesce(jsonb_agg(row),'[]') into ranks from (
  select p.username,d.score,round((d.result->>'accuracy')::numeric,2) as accuracy from cc.beat_daily d join cc.players p on p.id=d.player_id
  where d.day=today and d.chart=cc.beat_chart_for_day_v2(today) order by d.score desc,d.updated_at,p.username limit 20
 ) row;
 return jsonb_build_object('ok',true,'version',2,'day',today,'chart',cc.beat_chart_for_day_v2(today),'bests',bests,'leaderboard',ranks);
end $$;
revoke all on function public.cc_beat_info_v2(text) from public;
grant execute on function public.cc_beat_info_v2(text) to anon,authenticated;
revoke all on function public.cc_beat_verified(text,uuid,integer,jsonb) from public,anon,authenticated;
revoke all on function public.cc_beat_duel_verified(text,uuid,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.cc_beat_verified(text,uuid,integer,jsonb) to service_role;
grant execute on function public.cc_beat_duel_verified(text,uuid,integer,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
