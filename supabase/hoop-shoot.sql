-- Hoop Shoot v1 and v2: deterministic score replay and existing asynchronous 1v1 rooms.
-- Apply after schema.sql on an existing casino. No player or balance data is reset.
begin;

create or replace function cc.hs_replay_rules(v_seed bigint, v_run jsonb, v_elapsed bigint, v_version integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_gain float8 := case v_version when 1 then 0.018 else 0.0153 end;
  v_max_side float8 := case v_version when 1 then 1580 else 1343 end;
  v_rim float8 := case v_version when 1 then 29000 else 27500 end;
  v_frames integer; v_taps integer[] := '{}'; v_item jsonb; v_t integer; v_prev integer := -1; v_i integer := 1;
  v_x float8 := 270000; v_y float8 := 552000; v_vx float8 := 0; v_vy float8 := 0;
  v_tick integer := 0; v_time integer := 2400; v_score integer := 0; v_baskets integer := 0; v_clean integer := 0;
  v_index integer := 0; v_hx float8 := 72000; v_hy float8 := 486000; v_side integer := -1;
  v_touched boolean := false; v_armed boolean := false; v_started boolean := false; v_cool integer := 0;
  v_phase text := 'ready'; v_sub integer; v_py float8; v_bx float8; v_sign integer; v_cx float8;
  v_dx float8; v_dy float8; v_d2 float8; v_d float8; v_nx float8; v_ny float8; v_dot float8;
  v_n bigint; v_edge integer;
begin
  if v_run is null or jsonb_typeof(v_run) <> 'object' or v_run->'version' is distinct from to_jsonb(v_version) or v_version not in (1,2)
    or jsonb_typeof(v_run->'frames') is distinct from 'number' or (v_run->>'frames') !~ '^(0|[1-9][0-9]*)$'
    or jsonb_typeof(v_run->'taps') is distinct from 'array' then return null; end if;
  v_frames := (v_run->>'frames')::integer;
  if v_frames not between 0 and 72000 or v_frames::numeric > v_elapsed::numeric * 120 / 1000 + 240
    or jsonb_array_length(v_run->'taps') > 6000 then return null; end if;
  for v_item in select value from jsonb_array_elements(v_run->'taps') loop
    if jsonb_typeof(v_item) <> 'number' or (v_item #>> '{}') !~ '^(0|[1-9][0-9]*)$' then return null; end if;
    v_t := (v_item #>> '{}')::integer;
    if v_t <= v_prev or v_t >= v_frames then return null; end if;
    v_prev := v_t; v_taps := array_append(v_taps,v_t);
  end loop;
  if v_frames > 0 and (v_taps[1] is null or v_taps[1] <> 0) then return null; end if;
  v_seed := greatest(1,v_seed % 2147483647);
  while v_tick < v_frames loop
    if v_phase = 'over' then return null; end if;
    if v_taps[v_i] = v_tick then
      if v_time <= 0 then return null; end if;
      v_vx := floor(greatest(-v_max_side,least(v_max_side,(v_hx-v_x)*v_gain))+.5);
      v_vy := -2900; v_phase := 'playing'; v_i := v_i+1;
    end if;
    v_tick := v_tick+1;
    if v_started or v_tick > 1200 then v_time := greatest(0,v_time-1); end if;
    if v_time = 0 then v_phase := 'last'; end if;
    if v_cool > 0 then v_cool := v_cool-1; end if;
    v_vy := least(7000,v_vy+54);
    for v_sub in 1..2 loop
      v_py := v_y; v_x := v_x+floor(v_vx/2+.5); v_y := v_y+floor(v_vy/2+.5);
      if v_x < 17000 then v_x := 17000; v_vx := floor(abs(v_vx)*.72::float8+.5); end if;
      if v_x > 343000 then v_x := 343000; v_vx := -floor(abs(v_vx)*.72::float8+.5); end if;
      if v_y < 62000 then v_y := 62000; v_vy := abs(v_vy); end if;
      if v_cool = 0 then
        v_bx := v_hx+v_side*42000;
        if (case when v_side<0 then v_x<v_bx+21000 else v_x>v_bx-21000 end) and v_y>v_hy-90000 and v_y<v_hy+66000 then
          if v_py <= v_hy-90000 then
            v_y := v_hy-90001; v_touched := true; v_vy := -floor(abs(v_vy)*.70::float8+.5);
          elsif v_py >= v_hy+66000 then
            v_y := v_hy+66001; v_touched := true; v_vy := floor(abs(v_vy)*.70::float8+.5);
          else
            v_sign := -v_side; v_x := v_bx+v_sign*21000;
            if v_vx*v_sign<0 then v_touched:=true;v_vx:=floor(-v_vx*.70::float8+.5);end if;
          end if;
        end if;
        for v_edge in 0..1 loop
          v_cx:=v_hx+case v_edge when 0 then -v_rim else v_rim end;
          v_dx:=v_x-v_cx;v_dy:=v_y-v_hy;v_d2:=v_dx*v_dx+v_dy*v_dy;
          if v_d2<400000000 then
            v_d:=sqrt(v_d2);
            v_nx:=case when v_d>0 then v_dx/v_d else 0 end;
            v_ny:=case when v_d>0 then v_dy/v_d else -1 end;
            v_x:=floor(v_cx+v_nx*20001+.5);v_y:=floor(v_hy+v_ny*20001+.5);
            v_dot:=v_vx*v_nx+v_vy*v_ny;
            if v_dot<0 then
              v_vx:=floor((v_vx-1.56::float8*v_dot*v_nx)*.985::float8+.5);
              v_vy:=floor((v_vy-1.56::float8*v_dot*v_ny)*.985::float8+.5);
              v_touched:=true;
            end if;
          end if;
        end loop;
        if v_y<v_hy-17000 then v_armed:=true;end if;
        if v_armed and v_vy>0 and v_py<v_hy+11000 and v_y>=v_hy+11000 and abs(v_x-v_hx)<v_rim-8000 then
          v_score:=v_score+case when v_touched then 1 else 2 end;
          v_baskets:=v_baskets+1;if not v_touched then v_clean:=v_clean+1;end if;
          v_time:=case when v_started then least(2400,v_time+240) else 2400 end;
          v_started:=true;v_phase:='playing';v_index:=v_index+1;
          v_n:=((v_seed%2147483647)*48271+v_index::bigint*69621+v_index::bigint*v_index*1500450271)%2147483647;
          v_hx:=case when v_index%2=1 then 288000 else 72000 end;
          v_hy:=(413+floor(v_n::float8/2147483647*113))*1000;
          v_side:=case when v_index%2=1 then 1 else -1 end;
          v_touched:=false;v_armed:=false;v_cool:=30;
        end if;
      end if;
      if v_y>=673000 then
        v_y:=673000;
        if v_time=0 then v_phase:='over';v_vy:=0;exit;end if;
        v_vy:=-floor(abs(v_vy)*.68::float8+.5);v_vx:=floor(v_vx*.82::float8+.5);v_touched:=true;
      end if;
    end loop;
    if v_tick>=72000 then v_phase:='over';end if;
  end loop;
  return jsonb_build_object('score',v_score,'baskets',v_baskets,'clean',v_clean,'ticks',v_tick,'time',v_time,
    'x',v_x,'y',v_y,'vx',v_vx,'vy',v_vy,'phase',v_phase,'index',v_index);
exception when numeric_value_out_of_range or invalid_text_representation then return null;
end $$;
revoke all on function cc.hs_replay_rules(bigint,jsonb,bigint,integer) from public,anon,authenticated;

-- Preserve the original v1 replay entry point for already-posted games.
create or replace function cc.hs_replay(v_seed bigint, v_run jsonb, v_elapsed bigint)
returns jsonb language sql immutable set search_path = '' as $$
  select cc.hs_replay_rules(v_seed,v_run,v_elapsed,1)
$$;
revoke all on function cc.hs_replay(bigint,jsonb,bigint) from public,anon,authenticated;

alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check (game in ('rooster','flight','hoop','hoop2','pulse') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');

-- Public capability check is read-only and exposes no player data.
create or replace function public.cc_hoop_info() returns jsonb
language sql stable set search_path = '' as $$ select '{"ok":true,"version":1,"versions":[1,2]}'::jsonb $$;
revoke all on function public.cc_hoop_info() from public;
grant execute on function public.cc_hoop_info() to anon,authenticated;

-- Existing replay, room, and settlement functions are extended below. Session checks,
-- locking, hidden opponent scores and idempotent payouts keep their existing behavior.

create or replace function cc.duel_score(v_game text, v_seed bigint, v_run jsonb, v_el bigint) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  v_moves jsonb; v_mv jsonb; v_t bigint; v_m integer; v_prev bigint := 0; v_end bigint;
  v_start integer; v_frames integer; v_flaps integer[] := '{}'; v_f integer; v_fprev integer := -1;
begin
  if v_run is null or jsonb_typeof(v_run) <> 'object' then return 0; end if;
  if v_game = 'hoop2' then return coalesce((cc.hs_replay_rules(v_seed,v_run,v_el,2)->>'score')::integer,0); end if;
  if v_game = 'hoop' then return coalesce((cc.hs_replay(v_seed,v_run,v_el)->>'score')::integer,0); end if;
  if v_game not in ('rooster','flight') then return 0; end if;
  if v_game = 'rooster' then
    v_moves := v_run -> 'moves';
    begin
      v_end := (v_run ->> 'end_ms')::bigint;
    exception when others then return 0;
    end;
    if v_moves is null or jsonb_typeof(v_moves) <> 'array' or jsonb_array_length(v_moves) > 20000 or v_end is null then return 0; end if;
    for v_mv in select value from jsonb_array_elements(v_moves) loop
      if jsonb_typeof(v_mv) <> 'array' then return 0; end if;
      begin
        v_t := (v_mv ->> 0)::bigint;
        v_m := (v_mv ->> 1)::integer;
      exception when others then return 0;
      end;
      if v_t is null or v_m is null or v_t < v_prev or v_t > v_el + 2000 or v_m not between 0 and 3 then return 0; end if;
      v_prev := v_t;
    end loop;
    if v_end < v_prev or v_end > v_el + 2000 then return 0; end if;
    return (cc.rs_replay(v_seed, v_moves, v_end, 1000000, 0.23::float8, 0.1::float8, 0.05::float8) ->> 'score')::integer;
  end if;
  begin
    v_start := (v_run ->> 'start')::integer;
    v_frames := (v_run ->> 'frames')::integer;
  exception when others then return 0;
  end;
  if v_start is null or v_start not between -8 and 8 or v_frames is null or v_frames < 0
    or v_frames::numeric > v_el::numeric * 30 / 1000 + 90 or jsonb_typeof(v_run -> 'flaps') is distinct from 'array'
    or jsonb_array_length(v_run -> 'flaps') > v_frames + 1 then return 0; end if;
  for v_mv in select value from jsonb_array_elements(v_run -> 'flaps') loop
    if jsonb_typeof(v_mv) <> 'number' then return 0; end if;
    begin
      v_f := (v_mv #>> '{}')::integer;
    exception when others then return 0;
    end;
    if v_f is null or v_f <= v_fprev or v_f >= v_frames then return 0; end if;
    v_flaps := v_flaps || v_f;
    v_fprev := v_f;
  end loop;
  return (cc.fl_replay(v_seed, v_start, v_flaps, 1000000, v_frames) ->> 'score')::integer;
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

create or replace function public.cc_duel_create(p_token text, p_game text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_p cc.players; d cc.duels; v_n integer;
begin
  if v_pid is null then return cc.err('auth'); end if;
  if p_game is null or (p_game not in ('rooster', 'flight', 'hoop', 'hoop2') and (p_game <> 'pulse' or to_regprocedure('public.cc_pulse_info()') is null)) then return cc.err('bad_game'); end if;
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

-- Updated clients can also finish legacy challenges. Old clients see only their original rules.
create or replace function public.cc_duel_list(p_token text, p_game text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_open jsonb; v_mine jsonb; v_p cc.players; v_id uuid;
begin
  if v_pid is null then return cc.err('auth'); end if;
  -- Settle a few overdue challenges, anyone's, so refunds never wait for their owners.
  for v_id in select id from cc.duels where state in ('hosting', 'open', 'guesting') and (
      (state = 'open' and opened_at < clock_timestamp() - interval '24 hours')
      or (state = 'hosting' and host_started < clock_timestamp() - interval '30 minutes')
      or (state = 'guesting' and guest_started < clock_timestamp() - interval '30 minutes'))
    order by created_at limit 10 loop
    perform cc.duel_sweep(v_id);
  end loop;
  select jsonb_agg(cc.duel_view(d, v_pid) order by d.opened_at desc) into v_open from
    (select * from cc.duels where (game = p_game or (p_game = 'hoop2' and game = 'hoop')) and state = 'open' and host_id <> v_pid order by opened_at desc limit 30) d;
  select jsonb_agg(cc.duel_view(d, v_pid) order by d.created_at desc) into v_mine from
    (select * from cc.duels where (game = p_game or (p_game = 'hoop2' and game = 'hoop')) and (host_id = v_pid or guest_id = v_pid) order by created_at desc limit 15) d;
  select * into v_p from cc.players where id = v_pid;
  return jsonb_build_object('ok', true, 'open', coalesce(v_open, '[]'), 'mine', coalesce(v_mine, '[]'), 'balance', v_p.balance, 'seq', v_p.seq,
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000));
end $$;

notify pgrst,'reload schema';
commit;
