begin;
-- Install after hoop-shoot.sql. Only the replay verifier can submit a derived score.
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
create or replace function public.cc_pulse_info() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('ok',true,'version',1)
$$;
revoke all on function public.cc_pulse_info() from public;
grant execute on function public.cc_pulse_info() to anon,authenticated;
create or replace function public.cc_duel_create(p_token text, p_game text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_p cc.players; d cc.duels; v_n integer;
begin
  if v_pid is null then return cc.err('auth'); end if;
  if p_game is null or p_game not in ('rooster', 'flight', 'hoop', 'hoop2','pulse') then return cc.err('bad_game'); end if;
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
  v_unit := case d.game when 'rooster' then ' rows' when 'hoop' then ' points' when 'hoop2' then ' points' when 'pulse' then ' points' else ' gates' end;
  perform 1 from cc.players where id in (d.host_id, d.guest_id) order by id for update;
  perform cc.move(d.host_id, v_hp);
  v_he := cc.record(d.host_id, case when d.game='hoop2' then 'hoop' else d.game end, d.host_bet, v_hp, '1v1 vs ' || v_gn || ' · ' || d.host_score || ' to ' || d.guest_score || v_unit);
  perform cc.move(d.guest_id, v_gp);
  v_ge := cc.record(d.guest_id, case when d.game='hoop2' then 'hoop' else d.game end, d.guest_bet, v_gp, '1v1 vs ' || v_hn || ' · ' || d.guest_score || ' to ' || d.host_score || v_unit);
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
  if d.game = 'pulse' then return cc.err('verified_replay_required'); end if;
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
create or replace function public.cc_pulse_verified_finish(p_token text, p_id uuid, p_ticks integer, p_score integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels; v_el bigint;
begin
  if v_pid is null then return cc.err('auth'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null or v_pid not in (d.host_id, coalesce(d.guest_id, d.host_id)) then return cc.err('duel_missing'); end if;
  if d.game <> 'pulse' or p_score is null or p_score not between 0 and 200000 or p_ticks is null or p_ticks not between 0 and 10800 then return cc.err('bad_run'); end if;
  if d.host_id = v_pid and d.state = 'hosting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.host_started)) * 1000)::bigint;
    if p_ticks * 1000 > (v_el+1500)*60 then return cc.err('bad_run'); end if;
    update cc.duels set state = 'open', host_score = p_score, opened_at = clock_timestamp()
     where id = d.id returning * into d;
  elsif d.guest_id = v_pid and d.state = 'guesting' then
    v_el := floor(extract(epoch from (clock_timestamp() - d.guest_started)) * 1000)::bigint;
    if p_ticks * 1000 > (v_el+1500)*60 then return cc.err('bad_run'); end if;
    update cc.duels set guest_score = p_score where id = d.id;
    d := cc.duel_settle(d.id);
  end if;
  return cc.duel_reply(d, v_pid);
end $$;

revoke all on function public.cc_pulse_verified_finish(text,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.cc_pulse_verified_finish(text,uuid,integer,integer) to service_role;
notify pgrst,'reload schema';
commit;
