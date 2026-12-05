-- Chaos Cum version 1. Apply after multiplayer.sql and solo-modes.sql.
begin;
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse','chaos') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
alter table cc.solo_offers drop constraint if exists solo_offers_game_check;
alter table cc.solo_offers add constraint solo_offers_game_check check(game in ('pulse','hoop','flight','rooster','chaos'));
alter table cc.solo_series drop constraint if exists solo_series_game_check;
alter table cc.solo_series add constraint solo_series_game_check check(game in ('pulse','hoop','flight','rooster','chaos'));
create or replace function public.cc_chaos_info() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('ok',true,'version',1,'duration',180)
$$;
revoke all on function public.cc_chaos_info() from public;
grant execute on function public.cc_chaos_info() to anon,authenticated;


-- The client-generated entry UUID makes a lost admission response safe to retry.
create or replace function public.cc_chaos_duel_create(p_token text,p_bet numeric,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); p cc.players; d cc.duels; amount integer;
begin
 if pid is null then return cc.err('auth'); end if;
 if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
 select * into p from cc.players where id=pid for update;
 select * into d from cc.duels where id=p_id;
 if d.id is not null then
  if d.host_id<>pid or d.game<>'chaos' or d.host_bet<>p_bet then return cc.err('duel_missing'); end if;
  d:=cc.duel_sweep(p_id);
  return cc.duel_reply(d,pid);
 end if;
 select count(*) into amount from cc.duels where host_id=pid and state in('hosting','open');
 if amount>=5 then return cc.err('duel_limit'); end if;
 if p.balance<p_bet then return cc.err('funds'); end if;
 perform cc.duel_forfeit(pid);
 insert into cc.duels(id,game,seed,state,host_id,host_bet)
  values(p_id,'chaos',1+floor(cc.rand()*2147483645)::bigint,'hosting',pid,p_bet) returning * into d;
 perform cc.move(pid,-p_bet);
 return cc.duel_reply(d,pid);
end $$;
create or replace function public.cc_chaos_duel_join(p_token text,p_id uuid,p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels;
begin
 if pid is null then return cc.err('auth'); end if;
 select * into d from cc.duels where id=p_id;
 if d.id is null or d.game<>'chaos' then return cc.err('duel_missing'); end if;
 if d.guest_id=pid and d.guest_bet<>p_bet then return cc.err('bad_bet'); end if;
 return public.cc_duel_join(p_token,p_id,p_bet);
end $$;
revoke all on function public.cc_chaos_duel_create(text,numeric,uuid),public.cc_chaos_duel_join(text,uuid,numeric) from public;
grant execute on function public.cc_chaos_duel_create(text,numeric,uuid),public.cc_chaos_duel_join(text,uuid,numeric) to anon,authenticated;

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
  v_unit := case when d.game like 'beat-%' then ' points' else case d.game when 'rooster' then ' rows' when 'hoop' then ' points' when 'hoop2' then ' points' when 'pulse' then ' points' when 'chaos' then ' points' else ' gates' end end;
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
  if d.game in ('pulse','chaos') or d.game like 'beat-%' then return cc.err('verified_replay_required'); end if;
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

create or replace function public.cc_chaos_verified_finish(p_token text, p_id uuid, p_ticks integer, p_score integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels; v_el bigint;
begin
  if v_pid is null then return cc.err('auth'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null or v_pid not in (d.host_id, coalesce(d.guest_id, d.host_id)) then return cc.err('duel_missing'); end if;
  if d.game <> 'chaos' or p_score is null or p_score not between 0 and 86400 or p_ticks is null or p_ticks not between 0 and 21600 then return cc.err('bad_run'); end if;
  if d.host_id = v_pid and d.state = 'hosting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.host_started)) * 1000)::bigint;
    if p_ticks::bigint * 1000 > (v_el+1500)*120 then return cc.err('bad_run'); end if;
    update cc.duels set state = 'open', host_score = p_score, opened_at = clock_timestamp()
     where id = d.id returning * into d;
  elsif d.guest_id = v_pid and d.state = 'guesting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.guest_started)) * 1000)::bigint;
    if p_ticks::bigint * 1000 > (v_el+1500)*120 then return cc.err('bad_run'); end if;
    update cc.duels set guest_score = p_score where id = d.id;
    d := cc.duel_settle(d.id);
  end if;
  return cc.duel_reply(d, v_pid);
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
revoke all on function public.cc_chaos_verified_finish(text,uuid,integer,integer),public.cc_solo_chaos_verified(text,uuid,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.cc_chaos_verified_finish(text,uuid,integer,integer),public.cc_solo_chaos_verified(text,uuid,integer,integer,integer) to service_role;
notify pgrst,'reload schema';
commit;
