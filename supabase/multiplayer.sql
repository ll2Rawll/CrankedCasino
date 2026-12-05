-- Multiplayer: 1v1 challenges for Road Rooster and Night Flight, and shared Blackjack tables.
-- Run after schema.sql. Additive and safe to reapply to an existing casino.
begin;

-- ───────────────────────────── 1v1 challenges ───────────────────────────────
-- Asynchronous: the host stakes a bet and plays at once; the score stays hidden and the
-- challenge is listed. Anyone can accept with their own bet and play the same course. The
-- higher score wins 2× its own bet, the other bet is lost, and a tie refunds both. Runs are
-- replayed on the server like bet runs. A run left unfinished for 30 minutes scores 0, and a
-- challenge nobody accepts within 24 hours is refunded.
create table if not exists cc.duels (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game in ('rooster', 'flight')),
  seed bigint not null,
  state text not null check (state in ('hosting', 'open', 'guesting', 'done', 'expired')),
  host_id uuid not null references cc.players (id) on delete cascade,
  host_bet numeric(20, 2) not null check (cc.valid_bet(host_bet)),
  host_score integer,
  host_started timestamptz not null default clock_timestamp(),
  guest_id uuid references cc.players (id) on delete cascade,
  guest_bet numeric(20, 2) check (guest_bet is null or cc.valid_bet(guest_bet)),
  guest_score integer,
  guest_started timestamptz,
  host_pay numeric(20, 2),
  guest_pay numeric(20, 2),
  host_entry jsonb,
  guest_entry jsonb,
  created_at timestamptz not null default clock_timestamp(),
  opened_at timestamptz,
  settled_at timestamptz,
  check (guest_id is null or guest_id <> host_id)
);
create index if not exists duels_lobby on cc.duels (game, opened_at desc) where state = 'open';
create index if not exists duels_host on cc.duels (host_id, created_at desc);
create index if not exists duels_guest on cc.duels (guest_id, created_at desc);
create index if not exists duels_live on cc.duels (created_at) where state in ('hosting', 'open', 'guesting');
alter table cc.duels enable row level security;

-- A submitted run's score, replayed on the challenge's course. The same checks as bet runs:
-- times run forward and can't outrun the server's clock. A malformed run scores 0.
create or replace function cc.duel_score(v_game text, v_seed bigint, v_run jsonb, v_el bigint) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  v_moves jsonb; v_mv jsonb; v_t bigint; v_m integer; v_prev bigint := 0; v_end bigint;
  v_start integer; v_frames integer; v_flaps integer[] := '{}'; v_f integer; v_fprev integer := -1;
begin
  if v_run is null or jsonb_typeof(v_run) <> 'object' then return 0; end if;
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

-- Both scores are in: the higher one wins 2× its own bet; a tie refunds both.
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
  v_unit := case d.game when 'rooster' then ' rows' else ' gates' end;
  perform 1 from cc.players where id in (d.host_id, d.guest_id) order by id for update;
  perform cc.move(d.host_id, v_hp);
  v_he := cc.record(d.host_id, d.game, d.host_bet, v_hp, '1v1 vs ' || v_gn || ' · ' || d.host_score || ' to ' || d.guest_score || v_unit);
  perform cc.move(d.guest_id, v_gp);
  v_ge := cc.record(d.guest_id, d.game, d.guest_bet, v_gp, '1v1 vs ' || v_hn || ' · ' || d.guest_score || ' to ' || d.host_score || v_unit);
  update cc.duels set state = 'done', host_pay = v_hp, guest_pay = v_gp, host_entry = v_he, guest_entry = v_ge, settled_at = clock_timestamp()
   where id = d.id returning * into d;
  return d;
end $$;

-- Time limits, applied whenever a challenge is touched.
create or replace function cc.duel_sweep(v_id uuid) returns cc.duels
language plpgsql volatile set search_path = '' as $$
declare d cc.duels;
begin
  select * into d from cc.duels where id = v_id for update;
  if not found then return null; end if;
  if d.state = 'hosting' and d.host_started < clock_timestamp() - interval '30 minutes' then
    update cc.duels set state = 'open', host_score = 0, opened_at = clock_timestamp() where id = d.id returning * into d;
  elsif d.state = 'guesting' and d.guest_started < clock_timestamp() - interval '30 minutes' then
    update cc.duels set guest_score = 0 where id = d.id;
    d := cc.duel_settle(d.id);
  elsif d.state = 'open' and d.opened_at < clock_timestamp() - interval '24 hours' then
    perform 1 from cc.players where id = d.host_id for update;
    perform cc.move(d.host_id, d.host_bet);
    update cc.duels set state = 'expired', host_pay = d.host_bet, settled_at = clock_timestamp() where id = d.id returning * into d;
  end if;
  return d;
end $$;

-- Starting another run gives up this player's unfinished one (it scores 0).
create or replace function cc.duel_forfeit(v_pid uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in select id from cc.duels where (host_id = v_pid and state = 'hosting') or (guest_id = v_pid and state = 'guesting') order by id loop
    perform 1 from cc.duels where id = v_id for update;
    update cc.duels set state = 'open', host_score = 0, opened_at = clock_timestamp() where id = v_id and state = 'hosting';
    update cc.duels set guest_score = 0 where id = v_id and state = 'guesting';
    perform cc.duel_settle(v_id);
  end loop;
end $$;

create or replace function cc.duel_view(d cc.duels, v_viewer uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_seat integer := case when v_viewer = d.host_id then 0 when v_viewer = d.guest_id then 1 else -1 end;
  v_hn text; v_gn text; v_done boolean := d.state = 'done';
begin
  select username into v_hn from cc.players where id = d.host_id;
  select username into v_gn from cc.players where id = d.guest_id;
  return jsonb_build_object(
    'id', d.id, 'game', d.game, 'state', d.state, 'seat', v_seat, 'host', v_hn, 'guest', v_gn,
    'host_bet', d.host_bet, 'guest_bet', d.guest_bet,
    -- a score stays hidden from the other player until both are in
    'host_score', case when v_done or v_seat = 0 then d.host_score end,
    'guest_score', case when v_done or v_seat = 1 then d.guest_score end,
    'payout', case v_seat when 0 then d.host_pay when 1 then d.guest_pay end,
    'entry', case v_seat when 0 then d.host_entry when 1 then d.guest_entry end,
    'seed', case when (v_seat = 0 and d.state = 'hosting') or (v_seat = 1 and d.state = 'guesting') then d.seed end,
    'created', floor(extract(epoch from d.created_at) * 1000),
    'opened', floor(extract(epoch from d.opened_at) * 1000),
    'expires', floor(extract(epoch from d.opened_at + interval '24 hours') * 1000),
    'settled', floor(extract(epoch from d.settled_at) * 1000));
end $$;

create or replace function cc.duel_reply(d cc.duels, v_pid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'duel', cc.duel_view(d, v_pid), 'balance', p.balance, 'seq', p.seq,
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000)) from cc.players p where p.id = v_pid
$$;

create or replace function public.cc_duel_create(p_token text, p_game text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_p cc.players; d cc.duels; v_n integer;
begin
  if v_pid is null then return cc.err('auth'); end if;
  if p_game is null or p_game not in ('rooster', 'flight') then return cc.err('bad_game'); end if;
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

create or replace function public.cc_duel_join(p_token text, p_id uuid, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels; v_bal numeric;
begin
  if v_pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null then return cc.err('duel_missing'); end if;
  if d.host_id = v_pid then return cc.err('duel_own'); end if;
  if d.guest_id = v_pid then return cc.duel_reply(d, v_pid); end if;
  if d.state <> 'open' then return cc.err('duel_taken'); end if;
  select balance into v_bal from cc.players where id = v_pid for update;
  if v_bal < p_bet then return cc.err('funds'); end if;
  perform cc.duel_forfeit(v_pid);
  perform cc.move(v_pid, -p_bet);
  update cc.duels set state = 'guesting', guest_id = v_pid, guest_bet = p_bet, guest_started = clock_timestamp()
   where id = d.id returning * into d;
  return cc.duel_reply(d, v_pid);
end $$;

-- Submit a finished run: p_run is {moves, end_ms} for Road Rooster, {start, flaps, frames}
-- for Night Flight. Repeating it after the run counted just returns the challenge.
create or replace function public.cc_duel_finish(p_token text, p_id uuid, p_run jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels; v_el bigint;
begin
  if v_pid is null then return cc.err('auth'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null or v_pid not in (d.host_id, coalesce(d.guest_id, d.host_id)) then return cc.err('duel_missing'); end if;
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

create or replace function public.cc_duel_get(p_token text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); d cc.duels;
begin
  if v_pid is null then return cc.err('auth'); end if;
  d := cc.duel_sweep(p_id);
  if d.id is null or (d.state <> 'open' and v_pid not in (d.host_id, coalesce(d.guest_id, d.host_id))) then return cc.err('duel_missing'); end if;
  return cc.duel_reply(d, v_pid);
end $$;

-- Open challenges for a game (not your own), and your recent ones with their results.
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
    (select * from cc.duels where game = p_game and state = 'open' and host_id <> v_pid order by opened_at desc limit 30) d;
  select jsonb_agg(cc.duel_view(d, v_pid) order by d.created_at desc) into v_mine from
    (select * from cc.duels where game = p_game and (host_id = v_pid or guest_id = v_pid) order by created_at desc limit 15) d;
  select * into v_p from cc.players where id = v_pid;
  return jsonb_build_object('ok', true, 'open', coalesce(v_open, '[]'), 'mine', coalesce(v_mine, '[]'), 'balance', v_p.balance, 'seq', v_p.seq,
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000));
end $$;

-- ───────────────────────────── Blackjack tables ─────────────────────────────
-- Up to five players share a table and a six-deck shoe and each plays their own hand against
-- one dealer, with the single-player rules and payouts: blackjack 3:2, dealer stands on all
-- 17s and peeks with an ace or ten up, double on two cards, one split (split aces take one
-- card each). Betting closes 15 seconds after the first bet (sooner once everyone is in),
-- each decision has 20 seconds before the hand stands, results show for 7 seconds. Every
-- call moves the table along; a seat that stops polling sits out and leaves between rounds.
create table if not exists cc.bjm_tables (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phase text not null default 'idle' check (phase in ('idle', 'betting', 'playing', 'done')),
  round integer not null default 0,
  shoe text[] not null default '{}',
  cut integer not null default 0,
  dealer text[] not null default '{}',
  revealed boolean not null default false,
  turn integer,
  deadline timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists cc.bjm_seats (
  table_id uuid not null references cc.bjm_tables (id) on delete cascade,
  seat integer not null check (seat between 0 and 4),
  player_id uuid not null unique references cc.players (id) on delete cascade,
  seen_at timestamptz not null default clock_timestamp(),
  leaving boolean not null default false,
  bet numeric(20, 2) not null default 0,
  wagered numeric(20, 2) not null default 0,
  hands jsonb not null default '[]',
  active integer not null default 0,
  result jsonb,
  payout numeric(20, 2),
  entry jsonb,
  primary key (table_id, seat)
);
alter table cc.bjm_tables enable row level security;
alter table cc.bjm_seats enable row level security;

create or replace function cc.bjm_new_shoe() returns text[] language sql volatile set search_path = '' as $$
  select array_agg(c order by cc.rand()) from (
    select r || s as c from unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) r,
      unnest(array['S','H','D','C']) s, generate_series(1, 6) d) x
$$;

create or replace function cc.bjm_cards(v_hand jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x order by o), '{}') from jsonb_array_elements_text(v_hand -> 'c') with ordinality as e(x, o)
$$;

create or replace function cc.bjm_draw(v_tid uuid) returns text language plpgsql volatile set search_path = '' as $$
declare v_shoe text[]; v_n integer; v_c text;
begin
  select shoe into v_shoe from cc.bjm_tables where id = v_tid;
  v_n := coalesce(array_length(v_shoe, 1), 0);
  if v_n = 0 then
    v_shoe := cc.bjm_new_shoe();
    v_n := array_length(v_shoe, 1);
  end if;
  v_c := v_shoe[v_n];
  update cc.bjm_tables set shoe = v_shoe[1:v_n - 1] where id = v_tid;
  return v_c;
end $$;

create or replace function cc.bjm_settle(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare
  t cc.bjm_tables; s cc.bjm_seats; v_d integer; v_dbj boolean; v_h jsonb; v_cards text[]; v_v integer; v_b numeric;
  v_pay numeric; v_total numeric; v_res jsonb; v_label text; v_cls text; v_nat boolean; v_entry jsonb; v_info text;
begin
  update cc.bjm_tables set revealed = true, phase = 'done', turn = null, deadline = clock_timestamp() + interval '7 seconds'
   where id = v_tid returning * into t;
  v_d := (cc.bj_total(t.dealer))[1];
  v_dbj := cc.bj_is_bj(t.dealer);
  perform 1 from cc.players where id in (select player_id from cc.bjm_seats where table_id = v_tid and bet > 0) order by id for update;
  for s in select * from cc.bjm_seats where table_id = v_tid and bet > 0 order by seat loop
    v_total := 0;
    v_res := '[]';
    for i in 0 .. jsonb_array_length(s.hands) - 1 loop
      v_h := s.hands -> i;
      v_cards := cc.bjm_cards(v_h);
      v_b := (v_h ->> 'b')::numeric;
      v_v := (cc.bj_total(v_cards))[1];
      v_nat := jsonb_array_length(s.hands) = 1 and cc.bj_is_bj(v_cards);
      v_pay := 0;
      if v_nat and not v_dbj then v_pay := v_b * 2.5; v_label := 'Blackjack'; v_cls := 'bj';
      elsif v_nat and v_dbj then v_pay := v_b; v_label := 'Push'; v_cls := 'push';
      elsif v_v > 21 then v_label := 'Bust'; v_cls := 'loss';
      elsif v_dbj then v_label := 'Dealer blackjack'; v_cls := 'loss';
      elsif v_d > 21 or v_v > v_d then v_pay := v_b * 2; v_label := case when v_d > 21 then 'Dealer busts' else 'Win' end; v_cls := 'win';
      elsif v_v = v_d then v_pay := v_b; v_label := 'Push'; v_cls := 'push';
      else v_label := 'Lose'; v_cls := 'loss';
      end if;
      v_pay := round(v_pay, 2);
      v_total := v_total + v_pay;
      v_res := v_res || jsonb_build_object('label', v_label, 'cls', v_cls, 'pay', v_pay, 'bet', v_b);
    end loop;
    v_total := round(v_total, 2);
    v_info := 'table · ' || case when jsonb_array_length(s.hands) > 1 then 'split · ' else '' end
      || 'dealer ' || case when v_dbj then 'BJ' when v_d > 21 then 'bust' else v_d::text end;
    v_entry := cc.record(s.player_id, 'blackjack', s.wagered, v_total, v_info);
    perform cc.move(s.player_id, v_total);
    update cc.bjm_seats set result = v_res, payout = v_total, entry = v_entry where table_id = v_tid and seat = s.seat;
  end loop;
end $$;

-- The dealer plays (only if a hand is still standing), then every bet settles.
create or replace function cc.bjm_dealer(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare v_dealer text[]; v_live boolean;
begin
  select dealer into v_dealer from cc.bjm_tables where id = v_tid;
  select exists (select 1 from cc.bjm_seats s, jsonb_array_elements(s.hands) h
    where s.table_id = v_tid and s.bet > 0 and (cc.bj_total(cc.bjm_cards(h)))[1] <= 21
      and not (jsonb_array_length(s.hands) = 1 and cc.bj_is_bj(cc.bjm_cards(h)))) into v_live;
  if v_live then
    while (cc.bj_total(v_dealer))[1] < 17 loop
      v_dealer := v_dealer || cc.bjm_draw(v_tid);
    end loop;
    update cc.bjm_tables set dealer = v_dealer where id = v_tid;
  end if;
  perform cc.bjm_settle(v_tid);
end $$;

-- Hand the turn to the first hand still in play, with a fresh timer; none left, the dealer plays.
create or replace function cc.bjm_advance(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare s cc.bjm_seats;
begin
  for s in select * from cc.bjm_seats where table_id = v_tid and bet > 0 order by seat loop
    for i in 0 .. jsonb_array_length(s.hands) - 1 loop
      if not coalesce((s.hands -> i ->> 'd')::boolean, false) then
        update cc.bjm_seats set active = i where table_id = v_tid and seat = s.seat;
        update cc.bjm_tables set phase = 'playing', turn = s.seat, deadline = clock_timestamp() + interval '20 seconds' where id = v_tid;
        return;
      end if;
    end loop;
  end loop;
  perform cc.bjm_dealer(v_tid);
end $$;

create or replace function cc.bjm_deal(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare v_seat integer; v_up text; v_hole text;
begin
  -- one card each, the dealer's up card, a second card each, then the hole card
  for v_seat in select seat from cc.bjm_seats where table_id = v_tid and bet > 0 order by seat loop
    update cc.bjm_seats set active = 0, hands = jsonb_build_array(jsonb_build_object('c', jsonb_build_array(cc.bjm_draw(v_tid)), 'b', bet, 'd', false, 'x', false))
     where table_id = v_tid and seat = v_seat;
  end loop;
  v_up := cc.bjm_draw(v_tid);
  for v_seat in select seat from cc.bjm_seats where table_id = v_tid and bet > 0 order by seat loop
    update cc.bjm_seats set hands = jsonb_set(hands, '{0,c}', (hands -> 0 -> 'c') || to_jsonb(cc.bjm_draw(v_tid)))
     where table_id = v_tid and seat = v_seat;
  end loop;
  v_hole := cc.bjm_draw(v_tid);
  update cc.bjm_tables set dealer = array[v_up, v_hole], revealed = false where id = v_tid;
  -- naturals stand; the dealer peeks under an ace or a ten
  update cc.bjm_seats set hands = jsonb_set(hands, '{0,d}', 'true') where table_id = v_tid and bet > 0 and cc.bj_is_bj(cc.bjm_cards(hands -> 0));
  if cc.bj_val(v_up) >= 10 and cc.bj_is_bj(array[v_up, v_hole]) then
    perform cc.bjm_settle(v_tid);
  else
    perform cc.bjm_advance(v_tid);
  end if;
end $$;

-- The hand in turn stands (the player chose to, ran out of time, or left).
create or replace function cc.bjm_stand(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare t cc.bjm_tables;
begin
  select * into t from cc.bjm_tables where id = v_tid;
  update cc.bjm_seats set hands = jsonb_set(hands, array[active::text, 'd'], 'true') where table_id = v_tid and seat = t.turn;
  perform cc.bjm_advance(v_tid);
end $$;

-- Clear the table for the next round: leavers and quiet seats go, the shoe reshuffles past the cut.
create or replace function cc.bjm_reset(v_tid uuid) returns void language plpgsql volatile set search_path = '' as $$
begin
  delete from cc.bjm_seats where table_id = v_tid and (leaving or seen_at < clock_timestamp() - interval '40 seconds');
  update cc.bjm_seats set bet = 0, wagered = 0, hands = '[]', active = 0, result = null, payout = null, entry = null where table_id = v_tid;
  update cc.bjm_tables set phase = 'idle', round = round + 1, dealer = '{}', revealed = false, turn = null, deadline = null,
    shoe = case when coalesce(array_length(shoe, 1), 0) < cut then cc.bjm_new_shoe() else shoe end,
    cut = case when coalesce(array_length(shoe, 1), 0) < cut then floor(312 * (0.2 + cc.randint(1000) / 10000.0))::integer else cut end
   where id = v_tid;
end $$;

-- Move a table along to now: close betting, time out turns, finish rounds.
create or replace function cc.bjm_tick(v_tid uuid) returns cc.bjm_tables language plpgsql volatile set search_path = '' as $$
declare t cc.bjm_tables; v_n integer; v_in integer; v_away boolean;
begin
  for v_guard in 1 .. 40 loop
    select * into t from cc.bjm_tables where id = v_tid for update;
    if not found then return null; end if;
    if t.phase = 'idle' then
      delete from cc.bjm_seats where table_id = v_tid and (leaving or seen_at < clock_timestamp() - interval '40 seconds');
      exit;
    elsif t.phase = 'betting' then
      delete from cc.bjm_seats where table_id = v_tid and bet = 0 and (leaving or seen_at < clock_timestamp() - interval '40 seconds');
      select count(*), count(*) filter (where bet > 0) into v_n, v_in from cc.bjm_seats where table_id = v_tid and not leaving;
      if v_in = 0 and not exists (select 1 from cc.bjm_seats where table_id = v_tid and bet > 0) then
        update cc.bjm_tables set phase = 'idle', deadline = null where id = v_tid;
        exit;
      end if;
      if clock_timestamp() >= t.deadline or v_in = v_n then
        perform cc.bjm_deal(v_tid);
        continue;
      end if;
      exit;
    elsif t.phase = 'playing' then
      select leaving or seen_at < clock_timestamp() - interval '15 seconds' into v_away from cc.bjm_seats where table_id = v_tid and seat = t.turn;
      if v_away is null then
        perform cc.bjm_advance(v_tid);
        continue;
      end if;
      if clock_timestamp() >= t.deadline or v_away then
        perform cc.bjm_stand(v_tid);
        continue;
      end if;
      exit;
    else
      if clock_timestamp() >= t.deadline then
        perform cc.bjm_reset(v_tid);
        continue;
      end if;
      exit;
    end if;
  end loop;
  select * into t from cc.bjm_tables where id = v_tid;
  return t;
end $$;

-- What a player at (or looking at) the table sees: the hole card stays hidden until the dealer plays.
create or replace function cc.bjm_view(v_tid uuid, v_viewer uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  t cc.bjm_tables; v_seats jsonb := '[]'; s record; v_hands jsonb; v_h jsonb; v_cards text[]; v_tot integer[];
  v_can jsonb := jsonb_build_object('hit', false, 'stand', false, 'double', false, 'split', false);
  v_bal numeric; v_me integer; v_dealer jsonb; v_left integer;
begin
  select * into t from cc.bjm_tables where id = v_tid;
  if not found then return null; end if;
  select balance into v_bal from cc.players where id = v_viewer;
  for v_i in 0 .. 4 loop
    select st.*, p.username into s from cc.bjm_seats st join cc.players p on p.id = st.player_id where st.table_id = v_tid and st.seat = v_i;
    if not found then
      v_seats := v_seats || 'null'::jsonb;
      continue;
    end if;
    v_hands := '[]';
    for v_j in 0 .. jsonb_array_length(s.hands) - 1 loop
      v_h := s.hands -> v_j;
      v_cards := cc.bjm_cards(v_h);
      v_tot := cc.bj_total(v_cards);
      v_hands := v_hands || jsonb_build_object('cards', to_jsonb(v_cards), 'total', v_tot[1], 'soft', v_tot[2] = 1,
        'bet', (v_h ->> 'b')::numeric, 'done', coalesce((v_h ->> 'd')::boolean, false), 'doubled', coalesce((v_h ->> 'x')::boolean, false));
    end loop;
    if s.player_id = v_viewer then
      v_me := v_i;
      if t.phase = 'playing' and t.turn = v_i then
        v_h := s.hands -> s.active;
        v_cards := cc.bjm_cards(v_h);
        v_tot := cc.bj_total(v_cards);
        v_can := jsonb_build_object('hit', v_tot[1] < 21, 'stand', true,
          'double', array_length(v_cards, 1) = 2 and v_tot[1] < 21 and v_bal >= (v_h ->> 'b')::numeric,
          'split', jsonb_array_length(s.hands) = 1 and array_length(v_cards, 1) = 2 and cc.bj_val(v_cards[1]) = cc.bj_val(v_cards[2])
            and v_bal >= (v_h ->> 'b')::numeric);
      end if;
    end if;
    v_seats := v_seats || jsonb_build_object('seat', v_i, 'name', s.username, 'me', s.player_id = v_viewer, 'bet', s.bet, 'wagered', s.wagered,
      'hands', v_hands, 'active', s.active, 'result', s.result, 'payout', s.payout,
      'entry', case when s.player_id = v_viewer then s.entry end, 'leaving', s.leaving,
      'away', s.seen_at < clock_timestamp() - interval '15 seconds');
  end loop;
  v_dealer := case when t.phase in ('idle', 'betting') or coalesce(array_length(t.dealer, 1), 0) = 0 then '[]'::jsonb
    when t.revealed then to_jsonb(t.dealer) else jsonb_build_array(t.dealer[1], '??') end;
  v_left := coalesce(array_length(t.shoe, 1), 0);
  return jsonb_build_object('id', t.id, 'name', t.name, 'phase', t.phase, 'round', t.round, 'turn', t.turn,
    'deadline', floor(extract(epoch from t.deadline) * 1000), 'dealer', v_dealer,
    'dealer_total', case when jsonb_array_length(v_dealer) = 0 then null when t.revealed then (cc.bj_total(t.dealer))[1] else cc.bj_val(t.dealer[1]) end,
    'seats', v_seats, 'me', v_me, 'can', v_can, 'decks_left', round(v_left / 52.0, 1));
end $$;

create or replace function cc.bjm_reply(v_tid uuid, v_pid uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'table', cc.bjm_view(v_tid, v_pid), 'balance', p.balance, 'seq', p.seq,
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000)) from cc.players p where p.id = v_pid
$$;

-- Tables with seats, and the one you sit at. Empty tables close.
create or replace function public.cc_bjm_lobby(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); v_list jsonb; v_mine uuid; v_id uuid; v_p cc.players;
begin
  if v_pid is null then return cc.err('auth'); end if;
  -- All table locks use the same order as a player switching tables.
  for v_id in select id from cc.bjm_tables order by id loop
    perform cc.bjm_tick(v_id);
  end loop;
  delete from cc.bjm_tables t where not exists (select 1 from cc.bjm_seats where table_id = t.id) and t.created_at < clock_timestamp() - interval '1 minute';
  select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'phase', t.phase,
    'players', (select count(*) from cc.bjm_seats where table_id = t.id),
    'names', (select coalesce(jsonb_agg(p.username order by s.seat), '[]') from cc.bjm_seats s join cc.players p on p.id = s.player_id where s.table_id = t.id))
    order by t.created_at) into v_list from cc.bjm_tables t;
  -- A departing hand still settles, but the lobby must not auto-rejoin it.
  select table_id into v_mine from cc.bjm_seats where player_id = v_pid and not leaving;
  select * into v_p from cc.players where id = v_pid;
  return jsonb_build_object('ok', true, 'tables', coalesce(v_list, '[]'), 'mine', v_mine, 'balance', v_p.balance, 'seq', v_p.seq,
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000));
end $$;

-- Sit down: at p_table, or (null) at the busiest table with a free seat, or a new table.
create or replace function public.cc_bjm_join(p_token text, p_table uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); s cc.bjm_seats; v_tid uuid; v_seat integer; v_n integer;
  v_names text[] := array['Velvet', 'Midnight', 'Neon', 'Ace High', 'Gold Rush', 'Jade', 'Ruby', 'Lucky Seven'];
begin
  if v_pid is null then return cc.err('auth'); end if;
  -- Joining from two tabs must reserve one seat, not race the unique constraint.
  perform pg_advisory_xact_lock(hashtextextended('cc:bjm-seat:' || v_pid::text, 0));
  select * into s from cc.bjm_seats where player_id = v_pid;
  if found then
    -- Always lock tables before seats; lock both in order when switching.
    perform 1 from cc.bjm_tables where id = s.table_id or id = p_table order by id for update;
    select * into s from cc.bjm_seats where player_id = v_pid;
  end if;
  if found then
    if p_table is null or s.table_id = p_table then
      update cc.bjm_seats set seen_at = clock_timestamp(), leaving = false where player_id = v_pid;
      perform cc.bjm_tick(s.table_id);
      return cc.bjm_reply(s.table_id, v_pid);
    end if;
    if s.bet > 0 then return cc.err('table_active', jsonb_build_object('table_id', s.table_id)); end if;
    delete from cc.bjm_seats where player_id = v_pid;
  end if;
  if p_table is null then
    select t.id into v_tid from cc.bjm_tables t
     where (select count(*) from cc.bjm_seats where table_id = t.id) < 5
     order by (select count(*) from cc.bjm_seats where table_id = t.id) desc, t.created_at limit 1;
    if v_tid is null then
      select count(*) into v_n from cc.bjm_tables;
      if v_n >= 40 then return cc.err('tables_full'); end if;
      insert into cc.bjm_tables (name, shoe, cut) values (v_names[1 + v_n % 8] || ' ' || (1 + v_n), cc.bjm_new_shoe(),
        floor(312 * (0.2 + cc.randint(1000) / 10000.0))::integer) returning id into v_tid;
    end if;
  else
    v_tid := p_table;
  end if;
  perform 1 from cc.bjm_tables where id = v_tid for update;
  if not found then return cc.err('table_missing'); end if;
  select min(g) into v_seat from generate_series(0, 4) g where g not in (select seat from cc.bjm_seats where table_id = v_tid);
  if v_seat is null then return cc.err('table_full'); end if;
  insert into cc.bjm_seats (table_id, seat, player_id) values (v_tid, v_seat, v_pid);
  perform cc.bjm_tick(v_tid);
  return cc.bjm_reply(v_tid, v_pid);
end $$;

-- Poll: keeps your seat and moves the table along.
create or replace function public.cc_bjm_state(p_token text, p_table uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); t cc.bjm_tables;
begin
  if v_pid is null then return cc.err('auth'); end if;
  perform 1 from cc.bjm_tables where id = p_table for update;
  if not found then return cc.err('table_missing'); end if;
  update cc.bjm_seats set seen_at = clock_timestamp() where player_id = v_pid and table_id = p_table;
  t := cc.bjm_tick(p_table);
  if t.id is null then return cc.err('table_missing'); end if;
  return cc.bjm_reply(p_table, v_pid);
end $$;

create or replace function public.cc_bjm_bet(p_token text, p_table uuid, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); t cc.bjm_tables; s cc.bjm_seats; v_bal numeric;
begin
  if v_pid is null then return cc.err('auth'); end if;
  perform 1 from cc.bjm_tables where id = p_table for update;
  if not found then return cc.err('table_missing'); end if;
  update cc.bjm_seats set seen_at = clock_timestamp() where player_id = v_pid and table_id = p_table;
  t := cc.bjm_tick(p_table);
  if t.id is null then return cc.err('table_missing'); end if;
  select * into s from cc.bjm_seats where table_id = p_table and player_id = v_pid;
  if not found then return cc.err('not_seated'); end if;
  -- A bet already in this round (a retried call) just returns the table; results still
  -- showing from the last round mean waiting for the next.
  if t.phase = 'done' then return cc.err('round_active'); end if;
  if s.bet > 0 then return cc.bjm_reply(p_table, v_pid); end if;
  if t.phase <> 'idle' and t.phase <> 'betting' then return cc.err('round_active'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select balance into v_bal from cc.players where id = v_pid for update;
  if v_bal < p_bet then return cc.err('funds'); end if;
  perform cc.move(v_pid, -p_bet);
  update cc.bjm_seats set bet = p_bet, wagered = p_bet, leaving = false where table_id = p_table and player_id = v_pid;
  if t.phase = 'idle' then
    update cc.bjm_tables set phase = 'betting', deadline = clock_timestamp() + interval '15 seconds' where id = p_table;
  end if;
  perform cc.bjm_tick(p_table);
  return cc.bjm_reply(p_table, v_pid);
end $$;

create or replace function public.cc_bjm_act(p_token text, p_table uuid, p_action text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pid uuid := cc.auth(p_token); t cc.bjm_tables; s cc.bjm_seats; v_h jsonb; v_cards text[]; v_b numeric; v_tot integer;
  v_bal numeric; v_c text; v_c2 text; v_aces boolean; v_path text[];
begin
  if v_pid is null then return cc.err('auth'); end if;
  perform 1 from cc.bjm_tables where id = p_table for update;
  if not found then return cc.err('table_missing'); end if;
  update cc.bjm_seats set seen_at = clock_timestamp() where player_id = v_pid and table_id = p_table;
  t := cc.bjm_tick(p_table);
  if t.id is null then return cc.err('table_missing'); end if;
  select * into s from cc.bjm_seats where table_id = p_table and player_id = v_pid;
  if not found then return cc.err('not_seated'); end if;
  if t.phase <> 'playing' or t.turn is distinct from s.seat then return cc.err('not_your_turn') || jsonb_build_object('table', cc.bjm_view(p_table, v_pid)); end if;
  v_h := s.hands -> s.active;
  v_cards := cc.bjm_cards(v_h);
  v_b := (v_h ->> 'b')::numeric;
  v_tot := (cc.bj_total(v_cards))[1];
  v_path := array[s.active::text];
  if p_action = 'hit' then
    if v_tot >= 21 then return cc.err('bad_action'); end if;
    v_cards := v_cards || cc.bjm_draw(p_table);
    update cc.bjm_seats set hands = jsonb_set(jsonb_set(hands, v_path || 'c'::text, to_jsonb(v_cards)), v_path || 'd'::text,
      to_jsonb((cc.bj_total(v_cards))[1] >= 21)) where table_id = p_table and seat = s.seat;
  elsif p_action = 'stand' then
    update cc.bjm_seats set hands = jsonb_set(hands, v_path || 'd'::text, 'true') where table_id = p_table and seat = s.seat;
  elsif p_action = 'double' then
    select balance into v_bal from cc.players where id = v_pid for update;
    if array_length(v_cards, 1) <> 2 or v_tot >= 21 or v_bal < v_b then return cc.err(case when v_bal < v_b then 'funds' else 'bad_action' end); end if;
    perform cc.move(v_pid, -v_b);
    v_cards := v_cards || cc.bjm_draw(p_table);
    update cc.bjm_seats set wagered = wagered + v_b,
      hands = jsonb_set(hands, v_path, jsonb_build_object('c', to_jsonb(v_cards), 'b', v_b * 2, 'd', true, 'x', true))
     where table_id = p_table and seat = s.seat;
  elsif p_action = 'split' then
    select balance into v_bal from cc.players where id = v_pid for update;
    if jsonb_array_length(s.hands) <> 1 or array_length(v_cards, 1) <> 2 or cc.bj_val(v_cards[1]) <> cc.bj_val(v_cards[2]) or v_bal < v_b then
      return cc.err(case when v_bal < v_b then 'funds' else 'bad_action' end);
    end if;
    perform cc.move(v_pid, -v_b);
    v_aces := left(v_cards[1], length(v_cards[1]) - 1) = 'A';
    v_c := cc.bjm_draw(p_table);
    v_c2 := cc.bjm_draw(p_table);
    update cc.bjm_seats set wagered = wagered + v_b, active = 0, hands = jsonb_build_array(
      jsonb_build_object('c', jsonb_build_array(v_cards[1], v_c), 'b', v_b, 'x', false, 'd', v_aces or (cc.bj_total(array[v_cards[1], v_c]))[1] = 21),
      jsonb_build_object('c', jsonb_build_array(v_cards[2], v_c2), 'b', v_b, 'x', false, 'd', v_aces or (cc.bj_total(array[v_cards[2], v_c2]))[1] = 21))
     where table_id = p_table and seat = s.seat;
  else
    return cc.err('bad_action');
  end if;
  perform cc.bjm_advance(p_table);
  perform cc.bjm_tick(p_table);
  return cc.bjm_reply(p_table, v_pid);
end $$;

-- Stand up. Before the cards come out a placed bet is returned; mid-hand the hand plays out
-- (its turns stand) and pays as usual, and the seat frees up after the round.
create or replace function public.cc_bjm_leave(p_token text, p_table uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_pid uuid := cc.auth(p_token); t cc.bjm_tables; s cc.bjm_seats; v_p cc.players;
begin
  if v_pid is null then return cc.err('auth'); end if;
  perform pg_advisory_xact_lock(hashtextextended('cc:bjm-seat:' || v_pid::text, 0));
  t := cc.bjm_tick(p_table);
  select * into s from cc.bjm_seats where table_id = p_table and player_id = v_pid;
  if found then
    if s.bet = 0 or t.phase = 'idle' then
      delete from cc.bjm_seats where table_id = p_table and player_id = v_pid;
    elsif t.phase = 'betting' then
      perform 1 from cc.players where id = v_pid for update;
      perform cc.move(v_pid, s.bet);
      delete from cc.bjm_seats where table_id = p_table and player_id = v_pid;
    else
      update cc.bjm_seats set leaving = true where table_id = p_table and player_id = v_pid;
    end if;
    perform cc.bjm_tick(p_table);
  end if;
  delete from cc.bjm_tables x where x.id = p_table and not exists (select 1 from cc.bjm_seats where table_id = p_table);
  select * into v_p from cc.players where id = v_pid;
  return jsonb_build_object('ok', true, 'balance', v_p.balance, 'seq', v_p.seq);
end $$;

do $$ declare f text;
begin
  foreach f in array array['cc_duel_create(text,text,numeric)', 'cc_duel_join(text,uuid,numeric)', 'cc_duel_finish(text,uuid,jsonb)',
    'cc_duel_get(text,uuid)', 'cc_duel_list(text,text)', 'cc_bjm_lobby(text)', 'cc_bjm_join(text,uuid)', 'cc_bjm_state(text,uuid)',
    'cc_bjm_bet(text,uuid,numeric)', 'cc_bjm_act(text,uuid,text)', 'cc_bjm_leave(text,uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

-- BEGIN HOOP SHOOT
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
alter table cc.duels add constraint duels_game_check check (game in ('rooster','flight','hoop','hoop2','pulse','chaos') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');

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
  v_unit := case d.game when 'rooster' then ' rows' when 'hoop' then ' points' when 'hoop2' then ' points' else ' gates' end;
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
  if p_game is null or p_game not in ('rooster', 'flight', 'hoop', 'hoop2') then return cc.err('bad_game'); end if;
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

-- END HOOP SHOOT

-- Pulse Cut replay-verified challenges
begin;
-- Install after hoop-shoot.sql. Only the replay verifier can submit a derived score.
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse','chaos') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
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

-- Beat Bloom: rhythm sessions, daily rankings and verified battles.
begin;
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse','chaos') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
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

-- Beat Bloom soundtrack/chart version 2, preserving version 1.
-- Keep v1 games playable while the new soundtrack uses independent charts and rankings.
begin;
alter table cc.duels drop constraint if exists duels_game_check;
alter table cc.duels add constraint duels_game_check check(game in ('rooster','flight','hoop','hoop2','pulse','chaos') or game ~ '^beat-(v2-)?(garden|chrome|sugar)-(chill|groove|rush)$');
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
  if p_game is null or p_game not in ('pulse','hoop','flight','rooster') then return cc.err('bad_game'); end if;
  perform 1 from cc.players where id=pid for update;
  baseline:=case p_game when 'pulse' then 600 when 'hoop' then 10 when 'flight' then 10 else 20 end;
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
  if s.game='pulse' then return cc.err('verified_replay_required'); end if;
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

-- Chaos Cum installation block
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
