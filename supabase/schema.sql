-- ─────────────────────────────────────────────────────────────────────────────
--  CrankedCasino · casino server (Supabase / Postgres 15+)
--
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run again: it upgrades in place and never deletes players.
--
--  Every account, balance change and game result lives in here. Players can't
--  edit their chips, reset by clearing their browser, or redeem a promo twice.
--  The website only calls the public.cc_* functions at the bottom.
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto with schema extensions;

-- Private schema: not exposed through the Supabase API, so tables can only be
-- touched by the functions below.
create schema if not exists cc;
revoke all on schema cc from public;

-- ───────────────────────────── settings ─────────────────────────────────────
-- Tweak these any time in Table Editor → cc.settings (no redeploy needed).
create table if not exists cc.settings (key text primary key, value numeric not null, note text);
insert into cc.settings (key, value, note) values
  ('start_balance', 1000, 'Chips every new player starts with'),
  ('ad_reward', 1000, 'Chips for watching one rewarded ad'),
  ('ad_cooldown_seconds', 120, 'Wait between rewarded ads'),
  ('ad_daily_cap', 20, 'Rewarded ads per player per day (UTC)'),
  ('signups_per_ip_per_day', 4, 'New accounts allowed per network per day'),
  ('login_attempts', 8, 'Wrong passwords before a short lockout'),
  ('lockout_minutes', 10, 'Lockout length after too many wrong passwords')
on conflict (key) do nothing;

-- ───────────────────────────── tables ───────────────────────────────────────
create table if not exists cc.players (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  username_key text not null unique,
  pass_hash text not null,
  balance numeric(20, 2) not null default 0 check (balance >= 0),
  seq bigint not null default 0,
  stats jsonb not null default '{}'::jsonb,
  biggest_win numeric(20, 2) not null default 0,
  bets integer not null default 0,
  ad_day date,
  ad_count integer not null default 0,
  ad_last timestamptz,
  failed_logins integer not null default 0,
  locked_until timestamptz,
  signup_ip text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists players_rank_idx on cc.players (balance desc, updated_at asc);
create index if not exists players_ip_idx on cc.players (signup_ip, created_at);

create table if not exists cc.sessions (
  token_hash bytea primary key,
  player_id uuid not null references cc.players (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used timestamptz not null default now()
);
create index if not exists sessions_player_idx on cc.sessions (player_id);

create table if not exists cc.bets (
  id bigint generated always as identity primary key,
  player_id uuid not null references cc.players (id) on delete cascade,
  game text not null,
  wager numeric(20, 2) not null,
  payout numeric(20, 2) not null,
  info text,
  created_at timestamptz not null default now()
);
create index if not exists bets_player_idx on cc.bets (player_id, id desc);

create table if not exists cc.promo_codes (code text primary key, chips numeric(20, 2) not null check (chips > 0), active boolean not null default true, note text);
insert into cc.promo_codes (code, chips, note) values ('MAXWIN', 1000, 'MaxWin bonus') on conflict (code) do nothing;
create table if not exists cc.promo_redemptions (
  player_id uuid not null references cc.players (id) on delete cascade,
  code text not null references cc.promo_codes (code),
  created_at timestamptz not null default now(),
  primary key (player_id, code)
);
create index if not exists promo_redemptions_code_idx on cc.promo_redemptions(code);

create table if not exists cc.mines_rounds (
  player_id uuid primary key references cc.players (id) on delete cascade,
  bet numeric(20, 2) not null,
  mines integer not null,
  cells integer[] not null,
  revealed integer[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists cc.crash_rounds (
  player_id uuid primary key references cc.players (id) on delete cascade,
  bet numeric(20, 2) not null,
  auto numeric(12, 2),
  crash_point numeric(12, 2) not null,
  started_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists cc.rooster_runs (
  player_id uuid primary key references cc.players (id) on delete cascade,
  bet numeric(20, 2) not null,
  seed bigint not null,
  started_at timestamptz not null default clock_timestamp()
);
-- Bet runs aim for a row (25, 50, 100 or 200).
alter table cc.rooster_runs add column if not exists target integer not null default 25;

create table if not exists cc.flight_runs (
  player_id uuid primary key references cc.players (id) on delete cascade,
  bet numeric(20, 2) not null,
  target integer not null,
  seed bigint not null,
  started_at timestamptz not null default clock_timestamp()
);

create table if not exists cc.bj_shoes (
  player_id uuid primary key references cc.players (id) on delete cascade,
  cards text[] not null,
  cut integer not null
);
create table if not exists cc.bj_rounds (
  player_id uuid primary key references cc.players (id) on delete cascade,
  base numeric(20, 2) not null,
  wagered numeric(20, 2) not null,
  dealer text[] not null,
  h1 text[] not null,
  h2 text[] not null default '{}',
  b1 numeric(20, 2) not null,
  b2 numeric(20, 2) not null default 0,
  d1 boolean not null default false,
  d2 boolean not null default false,
  x1 boolean not null default false,
  x2 boolean not null default false,
  nhands integer not null default 1,
  active integer not null default 1,
  insurance numeric(20, 2) not null default 0,
  phase text not null,
  revealed boolean not null default false,
  created_at timestamptz not null default now()
);

alter table cc.settings enable row level security;
alter table cc.players enable row level security;
alter table cc.sessions enable row level security;
alter table cc.bets enable row level security;
alter table cc.promo_codes enable row level security;
alter table cc.promo_redemptions enable row level security;
alter table cc.mines_rounds enable row level security;
alter table cc.crash_rounds enable row level security;
alter table cc.bj_shoes enable row level security;
alter table cc.rooster_runs enable row level security;
alter table cc.flight_runs enable row level security;
alter table cc.bj_rounds enable row level security;

-- ───────────────────────────── helpers ──────────────────────────────────────
create or replace function cc.rand() returns double precision language sql volatile set search_path = '' as $$
  select ('x' || encode(extensions.gen_random_bytes(7), 'hex'))::bit(56)::bigint / 72057594037927936.0::double precision
$$;

create or replace function cc.randint(n integer) returns integer language sql volatile set search_path = '' as $$
  select least(n - 1, floor(cc.rand() * n)::integer)
$$;

create or replace function cc.cfg(k text) returns numeric language sql stable set search_path = '' as $$
  select value from cc.settings where key = k
$$;

create or replace function cc.err(code text, extra jsonb default '{}'::jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', code) || extra
$$;

create or replace function cc.valid_bet(b numeric) returns boolean language sql immutable set search_path = '' as $$
  select b is not null and b >= 0.01 and b <= 1000000000000 and b = round(b, 2)
$$;

create or replace function cc.client_ip() returns text language plpgsql stable set search_path = '' as $$
declare h jsonb;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;
  if h is null then return null; end if;
  return nullif(btrim(split_part(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip', h ->> 'x-forwarded-for', ''), ',', 1)), '');
end $$;

create or replace function cc.auth(p_token text) returns uuid language plpgsql volatile set search_path = '' as $$
declare v uuid;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  update cc.sessions set last_used = now()
   where token_hash = extensions.digest(p_token, 'sha256') and last_used < now() - interval '1 hour';
  select player_id into v from cc.sessions where token_hash = extensions.digest(p_token, 'sha256');
  return v;
end $$;

create or replace function cc.new_session(pid uuid) returns text language plpgsql volatile set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into cc.sessions (token_hash, player_id) values (extensions.digest(t, 'sha256'), pid);
  delete from cc.sessions where player_id = pid and token_hash not in (
    select token_hash from cc.sessions where player_id = pid order by last_used desc limit 10);
  return t;
end $$;

-- Change a balance and bump the version number the website uses to order updates.
create or replace function cc.move(pid uuid, delta numeric) returns cc.players language plpgsql volatile set search_path = '' as $$
declare p cc.players;
begin
  update cc.players set balance = balance + delta, seq = seq + 1, updated_at = now() where id = pid returning * into p;
  return p;
end $$;

-- Record a settled bet: history row + lifetime and per-game stats.
create or replace function cc.record(pid uuid, game text, wager numeric, payout numeric, info text) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  st jsonb;
  g jsonb;
  mult numeric := case when wager > 0 then round(payout / wager, 4) else 0 end;
  profit numeric := payout - wager;
  won integer := case when payout > wager then 1 else 0 end;
  t timestamptz := now();
begin
  select stats into st from cc.players where id = pid;
  st := coalesce(st, '{}'::jsonb);
  g := coalesce(st -> 'games' -> game, '{}'::jsonb);
  g := jsonb_build_object(
    'bets', coalesce((g ->> 'bets')::integer, 0) + 1,
    'wins', coalesce((g ->> 'wins')::integer, 0) + won,
    'wagered', round(coalesce((g ->> 'wagered')::numeric, 0) + wager, 2),
    'profit', round(coalesce((g ->> 'profit')::numeric, 0) + profit, 2),
    'bestMulti', greatest(coalesce((g ->> 'bestMulti')::numeric, 0), round(mult, 2)),
    'biggestWin', greatest(coalesce((g ->> 'biggestWin')::numeric, 0), payout));
  st := jsonb_build_object(
    'bets', coalesce((st ->> 'bets')::integer, 0) + 1,
    'wins', coalesce((st ->> 'wins')::integer, 0) + won,
    'wagered', round(coalesce((st ->> 'wagered')::numeric, 0) + wager, 2),
    'profit', round(coalesce((st ->> 'profit')::numeric, 0) + profit, 2),
    'bestMulti', greatest(coalesce((st ->> 'bestMulti')::numeric, 0), round(mult, 2)),
    'biggestWin', greatest(coalesce((st ->> 'biggestWin')::numeric, 0), payout),
    'games', coalesce(st -> 'games', '{}'::jsonb) || jsonb_build_object(game, g));
  update cc.players
     set stats = st, bets = bets + 1, biggest_win = greatest(biggest_win, payout)
   where id = pid;
  insert into cc.bets (player_id, game, wager, payout, info, created_at) values (pid, game, wager, payout, info, t);
  delete from cc.bets where player_id = pid and id < (
    select min(id) from (select id from cc.bets where player_id = pid order by id desc limit 60) recent);
  return jsonb_build_object('g', game, 'a', wager, 'm', mult, 'p', payout, 't', floor(extract(epoch from t) * 1000), 'info', info);
end $$;

create or replace function cc.ads_state(p cc.players) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  used integer := case when p.ad_day = (now() at time zone 'utc')::date then p.ad_count else 0 end;
  wait integer := 0;
begin
  if p.ad_last is not null then
    wait := greatest(0, ceil(cc.cfg('ad_cooldown_seconds') - extract(epoch from (now() - p.ad_last)))::integer);
  end if;
  return jsonb_build_object('reward', cc.cfg('ad_reward'), 'left', greatest(0, cc.cfg('ad_daily_cap')::integer - used), 'wait', wait, 'cooldown', cc.cfg('ad_cooldown_seconds'));
end $$;

-- ───────────────────────────── crash engine ─────────────────────────────────
-- Multiplier after t ms = e^(0.00009·t). Crash point = 0.99 / (1 − U), floored.
create or replace function cc.crash_resolve(pid uuid) returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  r cc.crash_rounds;
  el double precision;
  k constant double precision := 0.00009;
  pay numeric;
  entry jsonb;
  p cc.players;
begin
  select * into r from cc.crash_rounds where player_id = pid for update;
  if not found then return jsonb_build_object('state', 'none'); end if;
  el := extract(epoch from (clock_timestamp() - r.started_at)) * 1000;
  if r.auto is not null and r.auto <= r.crash_point and el >= ln(r.auto::double precision) / k then
    pay := round(r.bet * r.auto, 2);
    entry := cc.record(pid, 'crash', r.bet, pay, 'auto @ ' || to_char(r.auto, 'FM999990.00') || '×');
    p := cc.move(pid, pay);
    delete from cc.crash_rounds where player_id = pid;
    return jsonb_build_object('state', 'cashed', 'mult', r.auto, 'payout', pay, 'crash_point', r.crash_point, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
  end if;
  if el >= ln(r.crash_point::double precision) / k then
    entry := cc.record(pid, 'crash', r.bet, 0, 'crashed @ ' || to_char(r.crash_point, 'FM999990.00') || '×');
    select * into p from cc.players where id = pid;
    delete from cc.crash_rounds where player_id = pid;
    return jsonb_build_object('state', 'crashed', 'crash_point', r.crash_point, 'payout', 0, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
  end if;
  return jsonb_build_object('state', case when el < 0 then 'waiting' else 'running' end, 'elapsed', el,
    'wager', r.bet, 'auto', r.auto, 'started_at', floor(extract(epoch from r.started_at) * 1000));
end $$;

-- ───────────────────────────── blackjack engine ─────────────────────────────
create or replace function cc.bj_val(c text) returns integer language sql immutable set search_path = '' as $$
  select case left(c, length(c) - 1) when 'A' then 11 when 'K' then 10 when 'Q' then 10 when 'J' then 10 else left(c, length(c) - 1)::integer end
$$;

-- Best total and whether an ace still counts as 11: returns {total, soft(0/1)}.
create or replace function cc.bj_total(cards text[]) returns integer[] language plpgsql immutable set search_path = '' as $$
declare t integer := 0; a integer := 0; c text;
begin
  foreach c in array coalesce(cards, '{}') loop
    t := t + cc.bj_val(c);
    if left(c, length(c) - 1) = 'A' then a := a + 1; end if;
  end loop;
  while t > 21 and a > 0 loop t := t - 10; a := a - 1; end loop;
  return array[t, case when a > 0 then 1 else 0 end];
end $$;

create or replace function cc.bj_is_bj(cards text[]) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(array_length(cards, 1), 0) = 2 and (cc.bj_total(cards))[1] = 21
$$;

create or replace function cc.bj_shuffle(pid uuid) returns void language plpgsql volatile set search_path = '' as $$
declare deck text[];
begin
  select array_agg(c order by cc.rand()) into deck from (
    select r || s as c from unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) r,
                            unnest(array['S','H','D','C']) s, generate_series(1, 6) d) x;
  insert into cc.bj_shoes (player_id, cards, cut) values (pid, deck, floor(312 * (0.2 + cc.randint(1000) / 10000.0))::integer)
  on conflict (player_id) do update set cards = excluded.cards, cut = excluded.cut;
end $$;

create or replace function cc.bj_draw(pid uuid) returns text language plpgsql volatile set search_path = '' as $$
declare arr text[]; n integer; c text;
begin
  select cards into arr from cc.bj_shoes where player_id = pid for update;
  n := coalesce(array_length(arr, 1), 0);
  if n = 0 then
    perform cc.bj_shuffle(pid);
    select cards into arr from cc.bj_shoes where player_id = pid;
    n := array_length(arr, 1);
  end if;
  c := arr[n];
  update cc.bj_shoes set cards = arr[1:n - 1] where player_id = pid;
  return c;
end $$;

-- What the player is allowed to see and do.
create or replace function cc.bj_view(r cc.bj_rounds, ev jsonb, extra jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  hands jsonb := '[]'::jsonb;
  dealer jsonb;
  t1 integer[] := cc.bj_total(r.h1);
  t2 integer[] := cc.bj_total(r.h2);
  cur text[];
  cur_bet numeric;
  ct integer;
  bal numeric;
  can jsonb := jsonb_build_object('hit', false, 'stand', false, 'double', false, 'split', false);
  left_cards integer;
begin
  select balance into bal from cc.players where id = r.player_id;
  select coalesce(array_length(cards, 1), 0) into left_cards from cc.bj_shoes where player_id = r.player_id;
  hands := hands || jsonb_build_object('cards', to_jsonb(r.h1), 'bet', r.b1, 'total', t1[1], 'soft', t1[2] = 1, 'done', r.d1, 'doubled', r.x1);
  if r.nhands = 2 then
    hands := hands || jsonb_build_object('cards', to_jsonb(r.h2), 'bet', r.b2, 'total', t2[1], 'soft', t2[2] = 1, 'done', r.d2, 'doubled', r.x2);
  end if;
  if r.revealed then dealer := to_jsonb(r.dealer); else dealer := jsonb_build_array(r.dealer[1], '??'); end if;
  if r.phase = 'player' then
    cur := case when r.active = 1 then r.h1 else r.h2 end;
    cur_bet := case when r.active = 1 then r.b1 else r.b2 end;
    ct := (cc.bj_total(cur))[1];
    can := jsonb_build_object(
      'hit', ct < 21,
      'stand', true,
      'double', array_length(cur, 1) = 2 and ct < 21 and bal >= cur_bet,
      'split', r.nhands = 1 and array_length(cur, 1) = 2 and cc.bj_val(cur[1]) = cc.bj_val(cur[2]) and bal >= cur_bet);
  end if;
  return jsonb_build_object(
    'ok', true, 'phase', r.phase, 'dealer', dealer,
    'dealer_total', case when r.revealed then (cc.bj_total(r.dealer))[1] else cc.bj_val(r.dealer[1]) end,
    'hands', hands, 'active', r.active, 'base', r.base, 'wagered', r.wagered, 'insurance', r.insurance, 'can', can,
    'events', coalesce(ev, '[]'::jsonb), 'decks_left', round(left_cards / 52.0, 1)) || extra;
end $$;

create or replace function cc.bj_settle(pid uuid, ev jsonb) returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  r cc.bj_rounds;
  d integer;
  dbj boolean;
  total numeric := 0;
  results jsonb := '[]'::jsonb;
  i integer;
  cards text[];
  bet numeric;
  v integer;
  is_nat boolean;
  pay numeric;
  label text;
  cls text;
  entry jsonb;
  p cc.players;
  info text;
begin
  select * into r from cc.bj_rounds where player_id = pid for update;
  if not r.revealed then
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'reveal', 'c', r.dealer[2]));
    r.revealed := true;
  end if;
  d := (cc.bj_total(r.dealer))[1];
  dbj := cc.bj_is_bj(r.dealer);
  for i in 1..r.nhands loop
    cards := case when i = 1 then r.h1 else r.h2 end;
    bet := case when i = 1 then r.b1 else r.b2 end;
    v := (cc.bj_total(cards))[1];
    is_nat := r.nhands = 1 and cc.bj_is_bj(cards);
    pay := 0;
    if is_nat and not dbj then pay := bet * 2.5; label := 'Blackjack +' || to_char(bet * 1.5, 'FM999999999990.00'); cls := 'bj';
    elsif is_nat and dbj then pay := bet; label := 'Push'; cls := 'push';
    elsif v > 21 then label := 'Bust'; cls := 'loss';
    elsif dbj then label := 'Lose'; cls := 'loss';
    elsif d > 21 or v > d then
      pay := bet * 2; cls := 'win';
      label := case when d > 21 then 'Dealer busts +' else 'Win +' end || to_char(bet, 'FM999999999990.00');
    elsif v = d then pay := bet; label := 'Push'; cls := 'push';
    else label := 'Lose'; cls := 'loss';
    end if;
    pay := round(pay, 2);
    total := total + pay;
    results := results || jsonb_build_object('label', label, 'cls', cls, 'pay', pay, 'bet', bet);
  end loop;
  if r.insurance > 0 and dbj then total := total + r.insurance * 3; end if;
  total := round(total, 2);
  info := case when r.nhands > 1 then 'split · ' else '' end || 'dealer ' || case when dbj then 'BJ' when d > 21 then 'bust' else d::text end;
  entry := cc.record(pid, 'blackjack', r.wagered, total, info);
  p := cc.move(pid, total);
  r.phase := 'done';
  delete from cc.bj_rounds where player_id = pid;
  return cc.bj_view(r, ev, jsonb_build_object('results', results, 'payout', total, 'wagered', r.wagered,
    'dealer_bj', dbj, 'insurance_paid', r.insurance > 0 and dbj, 'balance', p.balance, 'seq', p.seq, 'entry', entry));
end $$;

-- Dealer peek (ace or ten up) and naturals, after the insurance question.
create or replace function cc.bj_after_insurance(pid uuid, ev jsonb) returns jsonb language plpgsql volatile set search_path = '' as $$
declare r cc.bj_rounds; up integer;
begin
  select * into r from cc.bj_rounds where player_id = pid for update;
  up := cc.bj_val(r.dealer[1]);
  if up >= 10 then
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'peek'));
    if cc.bj_is_bj(r.dealer) then return cc.bj_settle(pid, ev); end if;
  end if;
  if cc.bj_is_bj(r.h1) then return cc.bj_settle(pid, ev); end if;
  update cc.bj_rounds set phase = 'player' where player_id = pid returning * into r;
  return cc.bj_view(r, ev, jsonb_build_object('balance', (select balance from cc.players where id = pid), 'seq', (select seq from cc.players where id = pid)));
end $$;

create or replace function cc.bj_dealer_turn(pid uuid, ev jsonb) returns jsonb language plpgsql volatile set search_path = '' as $$
declare r cc.bj_rounds; c text;
begin
  select * into r from cc.bj_rounds where player_id = pid for update;
  ev := ev || jsonb_build_array(jsonb_build_object('t', 'reveal', 'c', r.dealer[2]));
  update cc.bj_rounds set revealed = true, phase = 'dealer' where player_id = pid returning * into r;
  if (cc.bj_total(r.h1))[1] <= 21 or (r.nhands = 2 and (cc.bj_total(r.h2))[1] <= 21) then
    while (cc.bj_total(r.dealer))[1] < 17 loop
      c := cc.bj_draw(pid);
      update cc.bj_rounds set dealer = dealer || c where player_id = pid returning * into r;
      ev := ev || jsonb_build_array(jsonb_build_object('t', 'd', 'c', c));
    end loop;
  end if;
  return cc.bj_settle(pid, ev);
end $$;

-- ───────────────────────────── game tables ──────────────────────────────────
create or replace function cc.plinko_table(risk text, nrows integer) returns jsonb language sql immutable set search_path = '' as $$
  select ('{
  "low": {"8":[5.6,2.8,1.3,0.8,0.5,0.8,1.3,2.8,5.6],"9":[6.8,3.4,1.8,0.9,0.6,0.6,0.9,1.8,3.4,6.8],"10":[7.4,4.2,2.3,1.2,0.7,0.5,0.7,1.2,2.3,4.2,7.4],"11":[8.4,4.7,2.7,1.4,0.9,0.6,0.6,0.9,1.4,2.7,4.7,8.4],"12":[9,5.5,3.1,1.9,1.1,0.7,0.5,0.7,1.1,1.9,3.1,5.5,9],"13":[11,6.2,3.7,2.4,1.3,0.8,0.6,0.6,0.8,1.3,2.4,3.7,6.2,11],"14":[12,7.5,4.2,2.6,1.7,1,0.7,0.5,0.7,1,1.7,2.6,4.2,7.5,12],"15":[14,8.8,5.3,3.2,1.9,1.2,0.8,0.6,0.6,0.8,1.2,1.9,3.2,5.3,8.8,14],"16":[16,9.6,6,3.6,2.3,1.4,1,0.7,0.5,0.7,1,1.4,2.3,3.6,6,9.6,16]},
  "medium": {"8":[7.7,2,1.3,1,0.3,1,1.3,2,7.7],"9":[14,4.5,1.9,1.1,0.3,0.3,1.1,1.9,4.5,14],"10":[22,7.1,2.8,1.1,0.5,0.4,0.5,1.1,2.8,7.1,22],"11":[26,7.5,2.8,1.5,1.1,0.3,0.3,1.1,1.5,2.8,7.5,26],"12":[37,12,4.3,2.2,1.1,0.5,0.3,0.5,1.1,2.2,4.3,12,37],"13":[63,13,5,2,1.3,1.1,0.3,0.3,1.1,1.3,2,5,13,63],"14":[55,20,7.6,3.2,1.7,1.1,0.5,0.3,0.5,1.1,1.7,3.2,7.6,20,55],"15":[55,19,7,3,2,1.2,1.1,0.3,0.3,1.1,1.2,2,3,7,19,55],"16":[160,37,15,6.4,2.8,1.5,1.1,0.4,0.2,0.4,1.1,1.5,2.8,6.4,15,37,160]},
  "high": {"8":[29,4.7,1.1,0.4,0.2,0.4,1.1,4.7,29],"9":[28,4.9,1.9,1.2,0.1,0.1,1.2,1.9,4.9,28],"10":[58,9.7,2.9,1.2,0.3,0.1,0.3,1.2,2.9,9.7,58],"11":[74,12,2.7,1.3,1.2,0.1,0.1,1.2,1.3,2.7,12,74],"12":[130,23,5.2,1.8,1.2,0.3,0.1,0.3,1.2,1.8,5.2,23,130],"13":[330,46,10,2.8,1.2,0.4,0.1,0.1,0.4,1.2,2.8,10,46,330],"14":[370,54,11,3,1.4,1.2,0.3,0.1,0.3,1.2,1.4,3,11,54,370],"15":[610,110,22,5.9,2,1.2,0.4,0.1,0.1,0.4,1.2,2,5.9,22,110,610],"16":[1000,100,26,6.6,2,1.3,1.2,0.3,0.1,0.3,1.2,1.3,2,6.6,26,100,1000]}
  }'::jsonb) -> risk -> nrows::text
$$;

create or replace function cc.roulette_mult(k text, n integer) returns integer language sql immutable set search_path = '' as $$
  select case
    when k like 'n:%' then case when substr(k, 3)::integer = n then 36 else 0 end
    when k = 'red' then case when n = any (array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) then 2 else 0 end
    when k = 'black' then case when n > 0 and not n = any (array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) then 2 else 0 end
    when k = 'odd' then case when n % 2 = 1 then 2 else 0 end
    when k = 'even' then case when n > 0 and n % 2 = 0 then 2 else 0 end
    when k = 'low' then case when n between 1 and 18 then 2 else 0 end
    when k = 'high' then case when n between 19 and 36 then 2 else 0 end
    when k like 'dozen:%' then case when n > 0 and (n - 1) / 12 + 1 = substr(k, 7)::integer then 3 else 0 end
    when k = 'col:1' then case when n > 0 and n % 3 = 1 then 3 else 0 end
    when k = 'col:2' then case when n > 0 and n % 3 = 2 then 3 else 0 end
    when k = 'col:3' then case when n > 0 and n % 3 = 0 then 3 else 0 end
    else 0 end
$$;

-- Slots: 9 symbols (0 cherry … 6 seven, 7 wild, 8 scatter), 5 reels × 3 rows, 10 lines.
create or replace function cc.slot_grid() returns integer[] language plpgsql volatile set search_path = '' as $$
declare
  w numeric[] := array[19, 18, 16, 12, 9, 6, 4, 4.2, 2.5];
  g integer[] := '{}';
  r numeric;
  s integer;
begin
  for i in 1..15 loop
    r := cc.rand() * 90.7;
    s := 8;
    for j in 1..9 loop
      r := r - w[j];
      if r < 0 then s := j - 1; exit; end if;
    end loop;
    g := g || s;
  end loop;
  return g;
end $$;

-- Returns {total, fs} for one grid (cell index = reel*3 + row + 1).
create or replace function cc.slot_eval(g integer[], bet numeric, mult integer) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  lines integer[] := array[
    [1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],
    [0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[1,0,1,2,1]];
  pays integer[] := array[[6,20,50],[7,20,60],[8,25,80],[12,40,125],[20,60,200],[30,100,400],[50,200,750],[80,300,1500]];
  total numeric := 0;
  syms integer[];
  tg integer;
  cnt integer;
  wr integer;
  s integer;
  pt integer;
  pw integer;
  sc integer := 0;
  n integer;
begin
  for li in 1..10 loop
    syms := array[g[0 * 3 + lines[li][1] + 1], g[1 * 3 + lines[li][2] + 1], g[2 * 3 + lines[li][3] + 1], g[3 * 3 + lines[li][4] + 1], g[4 * 3 + lines[li][5] + 1]];
    tg := -1; cnt := 0;
    for i in 1..5 loop
      s := syms[i];
      exit when s = 8;
      if s = 7 then cnt := cnt + 1; continue; end if;
      if tg < 0 then tg := s; cnt := cnt + 1; continue; end if;
      if s = tg then cnt := cnt + 1; continue; end if;
      exit;
    end loop;
    wr := 0;
    while wr < 5 and syms[wr + 1] = 7 loop wr := wr + 1; end loop;
    pt := case when tg >= 0 and cnt >= 3 then pays[tg + 1][cnt - 2] else 0 end;
    pw := case when wr >= 3 then pays[8][wr - 2] else 0 end;
    if greatest(pt, pw) > 0 then total := total + round(greatest(pt, pw) * (bet / 10) * mult, 2); end if;
  end loop;
  for i in 1..15 loop if g[i] = 8 then sc := sc + 1; end if; end loop;
  n := least(sc, 5);
  if n >= 3 then total := total + round((case n when 3 then 2 when 4 then 10 else 50 end) * bet * mult, 2); end if;
  return jsonb_build_object('total', round(total, 2), 'fs', case when n = 3 then 8 when n = 4 then 12 when n >= 5 then 20 else 0 end);
end $$;

-- ═════════════════════════════ public API ═══════════════════════════════════
-- Everything below is what the website calls. All take the player's session
-- token and return JSON: { ok: true, ... } or { ok: false, error: "code" }.

create or replace function public.cc_signup(p_username text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_username, ''));
  ip text := cc.client_ip();
  pid uuid;
  tok text;
begin
  if v_name !~ '^[A-Za-z0-9_]{3,16}$' then return cc.err('bad_username'); end if;
  if length(coalesce(p_password, '')) < 6 or length(p_password) > 72 then return cc.err('bad_password'); end if;
  if exists (select 1 from cc.players where username_key = lower(v_name)) then return cc.err('taken'); end if;
  if ip is not null and (select count(*) from cc.players where signup_ip = ip and created_at > now() - interval '1 day') >= cc.cfg('signups_per_ip_per_day') then
    return cc.err('too_many_signups');
  end if;
  begin
    insert into cc.players (username, username_key, pass_hash, balance, signup_ip)
    values (v_name, lower(v_name), extensions.crypt(p_password, extensions.gen_salt('bf', 8)), cc.cfg('start_balance'), ip)
    returning id into pid;
  exception when unique_violation then
    return cc.err('taken');
  end;
  tok := cc.new_session(pid);
  return jsonb_build_object('ok', true, 'token', tok, 'me', public.cc_me(tok));
end $$;

create or replace function public.cc_login(p_username text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare p cc.players; tok text;
begin
  select * into p from cc.players where username_key = lower(btrim(coalesce(p_username, ''))) for update;
  if not found then
    perform extensions.crypt('timing', extensions.gen_salt('bf', 8));
    return cc.err('bad_login');
  end if;
  if p.locked_until is not null and p.locked_until > now() then
    return cc.err('locked', jsonb_build_object('wait', ceil(extract(epoch from (p.locked_until - now())))));
  end if;
  if extensions.crypt(coalesce(p_password, ''), p.pass_hash) <> p.pass_hash then
    if p.failed_logins + 1 >= cc.cfg('login_attempts') then
      update cc.players set failed_logins = 0, locked_until = now() + make_interval(mins => cc.cfg('lockout_minutes')::integer) where id = p.id;
    else
      update cc.players set failed_logins = failed_logins + 1 where id = p.id;
    end if;
    return cc.err('bad_login');
  end if;
  update cc.players set failed_logins = 0, locked_until = null where id = p.id;
  tok := cc.new_session(p.id);
  return jsonb_build_object('ok', true, 'token', tok, 'me', public.cc_me(tok));
end $$;

create or replace function public.cc_logout(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from cc.sessions where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256');
  return jsonb_build_object('ok', true);
end $$;

-- Full profile: balance, stats, recent bets, promos, ads and any unfinished round.
create or replace function public.cc_me(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  v_crash jsonb;
  v_mines jsonb;
  v_bj jsonb;
  v_rooster jsonb;
  v_flight jsonb;
  br cc.bj_rounds;
begin
  if pid is null then return cc.err('auth'); end if;
  perform cc.case_reconcile(pid);
  v_crash := cc.crash_resolve(pid);
  -- A run can't be resumed after a reload; one left open for 10 minutes counts as lost.
  if exists (select 1 from cc.rooster_runs where player_id = pid and started_at < now() - interval '10 minutes') then
    perform cc.rr_settle(pid, false, 0, 'abandoned');
  end if;
  if exists (select 1 from cc.flight_runs where player_id = pid and started_at < now() - interval '10 minutes') then
    perform cc.fl_settle(pid, false, 0, 'abandoned');
  end if;
  select jsonb_build_object('bet', bet, 'target', target, 'started', floor(extract(epoch from started_at) * 1000)) into v_rooster from cc.rooster_runs where player_id = pid;
  select jsonb_build_object('bet', bet, 'target', target, 'started', floor(extract(epoch from started_at) * 1000)) into v_flight from cc.flight_runs where player_id = pid;
  select * into p from cc.players where id = pid;
  select jsonb_build_object('bet', bet, 'mines', mines, 'revealed', to_jsonb(revealed)) into v_mines from cc.mines_rounds where player_id = pid;
  select * into br from cc.bj_rounds where player_id = pid;
  if found then v_bj := cc.bj_view(br, '[]'::jsonb); end if;
  return jsonb_build_object(
    'ok', true,
    'username', p.username,
    'balance', p.balance,
    'seq', p.seq,
    'stats', p.stats,
    'created', floor(extract(epoch from p.created_at) * 1000),
    'history', coalesce((select jsonb_agg(jsonb_build_object('g', game, 'a', wager, 'p', payout,
        'm', case when wager > 0 then round(payout / wager, 4) else 0 end, 't', floor(extract(epoch from created_at) * 1000), 'info', info) order by id desc)
      from (select * from cc.bets where player_id = pid order by id desc limit 40) b), '[]'::jsonb),
    'promos', coalesce((select jsonb_agg(code order by created_at) from cc.promo_redemptions where player_id = pid), '[]'::jsonb),
    'ads', cc.ads_state(p),
    'rounds', jsonb_build_object(
      'mines', v_mines,
      'crash', case when v_crash ->> 'state' in ('running', 'waiting') then v_crash else null end,
      'blackjack', v_bj,
      'rooster', v_rooster,
      'flight', v_flight));
end $$;

create or replace function public.cc_redeem(p_token text, p_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  pc cc.promo_codes;
  p cc.players;
begin
  if pid is null then return cc.err('auth'); end if;
  if v_code = '' then return cc.err('empty'); end if;
  select * into pc from cc.promo_codes where promo_codes.code = v_code and active;
  if not found then return cc.err('invalid', jsonb_build_object('code', v_code)); end if;
  perform 1 from cc.players where id = pid for update;
  begin
    insert into cc.promo_redemptions (player_id, code) values (pid, pc.code);
  exception when unique_violation then
    return cc.err('used', jsonb_build_object('code', v_code));
  end;
  p := cc.move(pid, pc.chips);
  return jsonb_build_object('ok', true, 'code', pc.code, 'chips', pc.chips, 'balance', p.balance, 'seq', p.seq);
end $$;

create or replace function public.cc_ad_reward(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  today date := (now() at time zone 'utc')::date;
  used integer;
  reward numeric := cc.cfg('ad_reward');
begin
  if pid is null then return cc.err('auth'); end if;
  select * into p from cc.players where id = pid for update;
  used := case when p.ad_day = today then p.ad_count else 0 end;
  if used >= cc.cfg('ad_daily_cap') then return cc.err('daily_cap', jsonb_build_object('ads', cc.ads_state(p))); end if;
  if p.ad_last is not null and now() - p.ad_last < make_interval(secs => cc.cfg('ad_cooldown_seconds')) then
    return cc.err('cooldown', jsonb_build_object('ads', cc.ads_state(p)));
  end if;
  update cc.players set ad_day = today, ad_count = used + 1, ad_last = now() where id = pid;
  p := cc.move(pid, reward);
  return jsonb_build_object('ok', true, 'chips', reward, 'balance', p.balance, 'seq', p.seq, 'ads', cc.ads_state(p));
end $$;

create or replace function public.cc_leaderboard(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x) order by x.rank), '[]'::jsonb) from (
    select row_number() over (order by balance desc, updated_at asc) as rank, username, balance, biggest_win, bets
    from cc.players order by balance desc, updated_at asc
    limit greatest(1, least(coalesce(p_limit, 50), 100))) x
$$;

create or replace function public.cc_rank(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); p cc.players;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into p from cc.players where id = pid;
  return jsonb_build_object('ok', true,
    'rank', 1 + (select count(*) from cc.players where balance > p.balance or (balance = p.balance and updated_at < p.updated_at)),
    'players', (select count(*) from cc.players));
end $$;

-- ── Plinko: one drop ──
create or replace function public.cc_plinko(p_token text, p_bet numeric, p_risk text, p_rows integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  path integer[] := '{}';
  k integer := 0;
  b integer;
  mult numeric;
  pay numeric;
  entry jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_risk is null or p_risk not in ('low', 'medium', 'high') or p_rows is null or p_rows < 8 or p_rows > 16 then return cc.err('bad_args'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id = pid for update;
  if p.balance < p_bet then return cc.err('funds'); end if;
  for i in 1..p_rows loop
    b := case when cc.rand() < 0.5 then 0 else 1 end;
    path := path || b;
    k := k + b;
  end loop;
  mult := (cc.plinko_table(p_risk, p_rows) ->> k)::numeric;
  pay := round(p_bet * mult, 2);
  entry := cc.record(pid, 'plinko', p_bet, pay, p_risk || ' · ' || p_rows || ' rows');
  p := cc.move(pid, pay - p_bet);
  return jsonb_build_object('ok', true, 'path', to_jsonb(path), 'k', k, 'mult', mult, 'payout', pay, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

-- ── Roulette: p_bets = {"red": 5, "n:17": 10, "dozen:2": 5, ...} ──
create or replace function public.cc_roulette(p_token text, p_bets jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  k text;
  v text;
  amt numeric;
  total numeric := 0;
  cnt integer := 0;
  n integer;
  pay numeric := 0;
  entry jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_bets is null or jsonb_typeof(p_bets) <> 'object' then return cc.err('bad_args'); end if;
  for k, v in select key, value from jsonb_each_text(p_bets) loop
    if k !~ '^(n:([0-9]|[12][0-9]|3[0-6])|red|black|odd|even|low|high|dozen:[123]|col:[123])$' then return cc.err('bad_args'); end if;
    begin
      amt := v::numeric;
    exception when others then
      return cc.err('bad_bet');
    end;
    if not cc.valid_bet(amt) then return cc.err('bad_bet'); end if;
    total := total + amt;
    cnt := cnt + 1;
  end loop;
  if cnt = 0 or cnt > 60 then return cc.err('bad_args'); end if;
  select * into p from cc.players where id = pid for update;
  if p.balance < total then return cc.err('funds'); end if;
  n := cc.randint(37);
  for k, v in select key, value from jsonb_each_text(p_bets) loop
    pay := pay + v::numeric * cc.roulette_mult(k, n);
  end loop;
  pay := round(pay, 2);
  entry := cc.record(pid, 'roulette', total, pay, n || ' ' || case when n = 0 then 'green' when cc.roulette_mult('red', n) > 0 then 'red' else 'black' end);
  p := cc.move(pid, pay - total);
  return jsonb_build_object('ok', true, 'number', n, 'payout', pay, 'wager', total, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

-- ── Slots: one paid spin plus any free spins it triggers ──
create or replace function public.cc_slots(p_token text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  g integer[];
  ev jsonb;
  base numeric;
  total numeric;
  queue integer;
  fs jsonb := '[]'::jsonb;
  fg integer[];
  fe jsonb;
  spins integer := 0;
  entry jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id = pid for update;
  if p.balance < p_bet then return cc.err('funds'); end if;
  g := cc.slot_grid();
  ev := cc.slot_eval(g, p_bet, 1);
  base := (ev ->> 'total')::numeric;
  total := base;
  queue := (ev ->> 'fs')::integer;
  while queue > 0 and spins < 300 loop
    queue := queue - 1;
    spins := spins + 1;
    fg := cc.slot_grid();
    fe := cc.slot_eval(fg, p_bet, 2);
    total := total + (fe ->> 'total')::numeric;
    queue := queue + (fe ->> 'fs')::integer;
    fs := fs || jsonb_build_object('grid', to_jsonb(fg), 'total', (fe ->> 'total')::numeric, 'fs', (fe ->> 'fs')::integer);
  end loop;
  total := round(total, 2);
  entry := cc.record(pid, 'slots', p_bet, total, case when spins > 0 then spins || ' free spins' else '' end);
  p := cc.move(pid, total - p_bet);
  return jsonb_build_object('ok', true, 'grid', to_jsonb(g), 'base', base, 'fs_award', (ev ->> 'fs')::integer, 'fs', fs,
    'total', total, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

-- ── Mines ──
create or replace function cc.mines_mult(m integer, k integer) returns numeric language plpgsql immutable set search_path = '' as $$
declare r double precision := 0.99;
begin
  for i in 0..k - 1 loop r := r * (25 - i)::double precision / (25 - m - i); end loop;
  return r::numeric;
end $$;

create or replace function public.cc_mines_start(p_token text, p_bet numeric, p_mines integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); p cc.players; cells integer[];
begin
  if pid is null then return cc.err('auth'); end if;
  if p_mines is null or p_mines < 1 or p_mines > 24 then return cc.err('bad_args'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id = pid for update;
  if exists (select 1 from cc.mines_rounds where player_id = pid) then return cc.err('round_active'); end if;
  if p.balance < p_bet then return cc.err('funds'); end if;
  select array_agg(x) into cells from (select x from generate_series(0, 24) x order by cc.rand() limit p_mines) s;
  insert into cc.mines_rounds (player_id, bet, mines, cells) values (pid, p_bet, p_mines, cells);
  p := cc.move(pid, -p_bet);
  return jsonb_build_object('ok', true, 'bet', p_bet, 'mines', p_mines, 'next', round(cc.mines_mult(p_mines, 1), 4), 'balance', p.balance, 'seq', p.seq);
end $$;

create or replace function cc.mines_finish(pid uuid, won boolean) returns jsonb language plpgsql volatile set search_path = '' as $$
declare r cc.mines_rounds; k integer; mult numeric; pay numeric := 0; entry jsonb; p cc.players;
begin
  select * into r from cc.mines_rounds where player_id = pid for update;
  k := coalesce(array_length(r.revealed, 1), 0);
  mult := case when won then cc.mines_mult(r.mines, k) else 0 end;
  if won then pay := round(r.bet * mult, 2); end if;
  entry := cc.record(pid, 'mines', r.bet, pay, r.mines || case when r.mines = 1 then ' mine' else ' mines' end);
  p := cc.move(pid, pay);
  delete from cc.mines_rounds where player_id = pid;
  return jsonb_build_object('ok', true, 'mult', round(mult, 4), 'payout', pay, 'cells', to_jsonb(r.cells), 'revealed', to_jsonb(r.revealed),
    'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

create or replace function public.cc_mines_reveal(p_token text, p_tile integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); r cc.mines_rounds; k integer;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into r from cc.mines_rounds where player_id = pid for update;
  if not found then return cc.err('no_round'); end if;
  if p_tile is null or p_tile < 0 or p_tile > 24 or p_tile = any (r.revealed) then return cc.err('bad_args'); end if;
  if p_tile = any (r.cells) then
    return cc.mines_finish(pid, false) || jsonb_build_object('mine', true, 'tile', p_tile);
  end if;
  update cc.mines_rounds set revealed = revealed || p_tile where player_id = pid returning * into r;
  k := array_length(r.revealed, 1);
  if k >= 25 - r.mines then
    return cc.mines_finish(pid, true) || jsonb_build_object('mine', false, 'tile', p_tile, 'cleared', true);
  end if;
  return jsonb_build_object('ok', true, 'mine', false, 'tile', p_tile, 'k', k,
    'mult', round(cc.mines_mult(r.mines, k), 4), 'next', round(cc.mines_mult(r.mines, k + 1), 4));
end $$;

create or replace function public.cc_mines_cashout(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); r cc.mines_rounds;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into r from cc.mines_rounds where player_id = pid for update;
  if not found then return cc.err('no_round'); end if;
  if coalesce(array_length(r.revealed, 1), 0) = 0 then return cc.err('no_gems'); end if;
  return cc.mines_finish(pid, true);
end $$;

-- ── Crash ──
drop function if exists public.cc_crash_cashout(text);
create or replace function public.cc_crash_start(p_token text, p_bet numeric, p_auto numeric default null, p_delay_ms integer default 0) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  st jsonb;
  cp numeric;
  starts timestamptz;
begin
  if pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  if p_auto is not null and (p_auto < 1.01 or p_auto > 10000 or p_auto <> round(p_auto, 2)) then return cc.err('bad_args'); end if;
  select * into p from cc.players where id = pid for update;
  st := cc.crash_resolve(pid);
  if st ->> 'state' in ('running', 'waiting') then return cc.err('round_active'); end if;
  select * into p from cc.players where id = pid;
  if p.balance < p_bet then return cc.err('funds'); end if;
  cp := least(10000, greatest(1, floor(0.99 / (1 - cc.rand()) * 100) / 100))::numeric;
  starts := clock_timestamp() + make_interval(secs => least(6000, greatest(0, coalesce(p_delay_ms, 0))) / 1000.0);
  insert into cc.crash_rounds (player_id, bet, auto, crash_point, started_at) values (pid, p_bet, p_auto, cp, starts);
  p := cc.move(pid, -p_bet);
  return jsonb_build_object('ok', true, 'state', 'waiting', 'bet', p_bet, 'auto', p_auto,
    'started_at', floor(extract(epoch from starts) * 1000), 'server_now', floor(extract(epoch from clock_timestamp()) * 1000),
    'balance', p.balance, 'seq', p.seq);
end $$;

-- p_at = the multiplier the player saw when they tapped (never pays more than the server's own clock).
create or replace function public.cc_crash_cashout(p_token text, p_at numeric default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  st jsonb;
  r cc.crash_rounds;
  el double precision;
  m numeric;
  pay numeric;
  entry jsonb;
  p cc.players;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id = pid for update;
  st := cc.crash_resolve(pid);
  if st ->> 'state' = 'none' then return cc.err('no_round'); end if;
  if st ->> 'state' in ('cashed', 'crashed') then return jsonb_build_object('ok', true) || st; end if;
  select * into r from cc.crash_rounds where player_id = pid for update;
  el := extract(epoch from (clock_timestamp() - r.started_at)) * 1000;
  if el < 0 then
    -- still counting down: cancel and refund
    p := cc.move(pid, r.bet);
    delete from cc.crash_rounds where player_id = pid;
    return jsonb_build_object('ok', true, 'state', 'cancelled', 'balance', p.balance, 'seq', p.seq);
  end if;
  m := floor(exp(0.00009 * el) * 100) / 100;
  if p_at is not null and p_at >= 1 then m := least(m, floor(p_at * 100) / 100); end if;
  m := greatest(1, m);
  pay := round(r.bet * m, 2);
  entry := cc.record(pid, 'crash', r.bet, pay, 'cashed @ ' || to_char(m, 'FM999990.00') || '×');
  p := cc.move(pid, pay);
  delete from cc.crash_rounds where player_id = pid;
  return jsonb_build_object('ok', true, 'state', 'cashed', 'mult', m, 'payout', pay, 'crash_point', r.crash_point,
    'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

create or replace function public.cc_crash_poll(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token);
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id = pid for update;
  return jsonb_build_object('ok', true, 'server_now', floor(extract(epoch from clock_timestamp()) * 1000)) || cc.crash_resolve(pid);
end $$;

-- ── Blackjack ──
create or replace function public.cc_bj_deal(p_token text, p_bet numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  r cc.bj_rounds;
  ev jsonb := '[]'::jsonb;
  c1 text; c2 text; d1 text; d2 text;
  shoe_left integer;
  shoe_cut integer;
begin
  if pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id = pid for update;
  select * into r from cc.bj_rounds where player_id = pid;
  if found then return cc.err('round_active', jsonb_build_object('round', cc.bj_view(r, '[]'::jsonb))); end if;
  if p.balance < p_bet then return cc.err('funds'); end if;
  p := cc.move(pid, -p_bet);
  select coalesce(array_length(cards, 1), 0), cut into shoe_left, shoe_cut from cc.bj_shoes where player_id = pid;
  if not found or shoe_left <= shoe_cut then
    perform cc.bj_shuffle(pid);
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'shuffle'));
  end if;
  c1 := cc.bj_draw(pid); d1 := cc.bj_draw(pid); c2 := cc.bj_draw(pid); d2 := cc.bj_draw(pid);
  ev := ev || jsonb_build_array(
    jsonb_build_object('t', 'p', 'h', 1, 'c', c1), jsonb_build_object('t', 'd', 'c', d1),
    jsonb_build_object('t', 'p', 'h', 1, 'c', c2), jsonb_build_object('t', 'd', 'c', '??'));
  insert into cc.bj_rounds (player_id, base, wagered, dealer, h1, b1, phase)
  values (pid, p_bet, p_bet, array[d1, d2], array[c1, c2], p_bet, 'dealing') returning * into r;
  if left(d1, length(d1) - 1) = 'A' and p.balance >= round(p_bet / 2, 2) and round(p_bet / 2, 2) >= 0.01 then
    update cc.bj_rounds set phase = 'insurance' where player_id = pid returning * into r;
    return cc.bj_view(r, ev, jsonb_build_object('balance', p.balance, 'seq', p.seq));
  end if;
  return cc.bj_after_insurance(pid, ev);
end $$;

create or replace function public.cc_bj_act(p_token text, p_action text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token);
  p cc.players;
  r cc.bj_rounds;
  v jsonb;
  ev jsonb := '[]'::jsonb;
  ins numeric;
  c text;
  moved text;
  cur text[];
  t integer;
  h integer;
  nxt integer;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into p from cc.players where id = pid for update;
  select * into r from cc.bj_rounds where player_id = pid for update;
  if not found then return cc.err('no_round'); end if;

  if r.phase = 'insurance' then
    if p_action = 'insure' then
      ins := round(r.base / 2, 2);
      if p.balance >= ins then
        p := cc.move(pid, -ins);
        update cc.bj_rounds set insurance = ins, wagered = wagered + ins where player_id = pid;
      end if;
    elsif p_action <> 'noinsure' then
      return cc.err('bad_action');
    end if;
    update cc.bj_rounds set phase = 'peek' where player_id = pid;
    return cc.bj_after_insurance(pid, ev);
  end if;

  if r.phase <> 'player' then return cc.err('bad_action'); end if;
  v := cc.bj_view(r, '[]'::jsonb);
  if not coalesce((v -> 'can' ->> p_action)::boolean, false) then return cc.err('bad_action'); end if;
  h := r.active;

  if p_action = 'hit' then
    c := cc.bj_draw(pid);
    if h = 1 then update cc.bj_rounds set h1 = h1 || c where player_id = pid returning * into r;
    else update cc.bj_rounds set h2 = h2 || c where player_id = pid returning * into r; end if;
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'p', 'h', h, 'c', c));
    t := (cc.bj_total(case when h = 1 then r.h1 else r.h2 end))[1];
    if t >= 21 then
      if h = 1 then update cc.bj_rounds set d1 = true where player_id = pid; else update cc.bj_rounds set d2 = true where player_id = pid; end if;
    end if;
  elsif p_action = 'stand' then
    if h = 1 then update cc.bj_rounds set d1 = true where player_id = pid; else update cc.bj_rounds set d2 = true where player_id = pid; end if;
  elsif p_action = 'double' then
    p := cc.move(pid, -(case when h = 1 then r.b1 else r.b2 end));
    c := cc.bj_draw(pid);
    if h = 1 then update cc.bj_rounds set wagered = wagered + b1, b1 = b1 * 2, x1 = true, d1 = true, h1 = h1 || c where player_id = pid;
    else update cc.bj_rounds set wagered = wagered + b2, b2 = b2 * 2, x2 = true, d2 = true, h2 = h2 || c where player_id = pid; end if;
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'p', 'h', h, 'c', c, 'x', true));
  elsif p_action = 'split' then
    p := cc.move(pid, -r.b1);
    moved := r.h1[2];
    update cc.bj_rounds set wagered = wagered + b1, h1 = array[h1[1]], h2 = array[moved], b2 = b1, nhands = 2 where player_id = pid;
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'split', 'c', moved));
    c := cc.bj_draw(pid);
    update cc.bj_rounds set h1 = h1 || c where player_id = pid;
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'p', 'h', 1, 'c', c));
    c := cc.bj_draw(pid);
    update cc.bj_rounds set h2 = h2 || c where player_id = pid returning * into r;
    ev := ev || jsonb_build_array(jsonb_build_object('t', 'p', 'h', 2, 'c', c));
    if left(moved, length(moved) - 1) = 'A' then
      update cc.bj_rounds set d1 = true, d2 = true where player_id = pid;
    else
      update cc.bj_rounds set d1 = (cc.bj_total(h1))[1] = 21, d2 = (cc.bj_total(h2))[1] = 21 where player_id = pid;
    end if;
  end if;

  select * into r from cc.bj_rounds where player_id = pid;
  if (r.active = 1 and r.d1) or (r.active = 2 and r.d2) then
    nxt := case when not r.d1 then 1 when r.nhands = 2 and not r.d2 then 2 else 0 end;
    if nxt = 0 then return cc.bj_dealer_turn(pid, ev); end if;
    update cc.bj_rounds set active = nxt where player_id = pid returning * into r;
  end if;
  select * into p from cc.players where id = pid;
  return cc.bj_view(r, ev, jsonb_build_object('balance', p.balance, 'seq', p.seq));
end $$;

-- ── Skill games: Road Rooster and Night Flight. The server picks a seed; the seed lays
-- out the course; the browser sends its moves (or flaps) and the server replays them
-- before paying. These functions mirror js/math.js, js/games/rooster-course.js and
-- js/games/flight-course.js operation for operation, so both sides agree exactly.

-- js/math.js hash01: three rounds of a 32-bit integer mix. Values are unsigned 32-bit.
create or replace function cc.u32_mul(a bigint, b bigint) returns bigint language sql immutable set search_path = '' as $$
  select ((a * (b & 65535)) + (((a * (b >> 16)) & 65535) << 16)) & 4294967295
$$;

create or replace function cc.mix32(x bigint) returns bigint language plpgsql immutable set search_path = '' as $$
begin
  x := x & 4294967295;
  x := x # (x >> 16);
  x := cc.u32_mul(x, 2146121005);
  x := x # (x >> 15);
  x := cc.u32_mul(x, 2221713035);
  return x # (x >> 16);
end $$;

create or replace function cc.hash01(seed bigint, a bigint, b bigint) returns float8 language sql immutable set search_path = '' as $$
  select cc.mix32(cc.mix32(cc.mix32((seed & 4294967295) # 739982445) # (a & 4294967295) # 695872825) # (b & 4294967295) # 495865383)::float8
    / 4294967296::float8
$$;

-- Bet targets (js/math.js RR_TARGETS and NF_TARGETS): goal → multiplier, 0 for anything else.
create or replace function cc.rr_target_mult(goal integer) returns numeric language sql immutable set search_path = '' as $$
  select (case goal when 25 then 1.2 when 50 then 1.5 when 100 then 2.5 when 200 then 9 else 0 end)::numeric
$$;
create or replace function cc.nf_target_mult(goal integer) returns numeric language sql immutable set search_path = '' as $$
  select (case goal when 5 then 1.5 when 10 then 2.5 when 25 then 8 when 50 then 30 else 0 end)::numeric
$$;

-- ── Road Rooster. Traffic lanes, and the collision maths for a rooster in column c.
do $$ begin
  create type cc.rr_lane as (kind text, dir integer, len float8, v float8, p float8, phase float8, blocked integer[]);
exception when duplicate_object then null;
end $$;
do $$ begin
  create type cc.rs_lane as (kind text, dir integer, len float8, v float8, p float8, phase float8, blocked integer[],
    speed float8, pads boolean, period float8, width float8, off float8);
exception when duplicate_object then null;
end $$;

-- The old highway chip run is gone: bet runs play the score course below.
drop function if exists public.cc_rooster_start(text, numeric);
drop function if exists public.cc_rooster_end(text, jsonb, integer, boolean);
drop function if exists cc.rr_replay(bigint, jsonb, bigint, float8, float8);
drop function if exists cc.rr_mult(integer);
drop function if exists cc.rr_lane(bigint, integer);
drop function if exists cc.rr_rand(bigint, integer, integer);

-- First time in [t0, t1] a vehicle touches a rooster in column c (half-width hb), or -1.
create or replace function cc.rr_hit(L cc.rr_lane, c integer, t0 float8, t1 float8, hb float8) returns float8 language plpgsql immutable set search_path = '' as $$
declare a float8; lw float8; x0 float8; u0 float8; dt float8;
begin
  if L.v is null then return -1; end if;
  a := case when L.dir = 1 then c::float8 + 0.5::float8 - hb else c::float8 + 0.5::float8 - hb - L.len end;
  lw := 2::float8 * hb + L.len;
  x0 := L.phase + L.dir::float8 * L.v * t0;
  u0 := (x0 - a) - L.p * floor((x0 - a) / L.p);
  if u0 < lw then return t0; end if;
  dt := t1 - t0;
  if L.dir = 1 then
    if u0 + L.v * dt >= L.p then return t0 + (L.p - u0) / L.v; end if;
  elsif u0 - L.v * dt < lw then
    return t0 + (u0 - lw) / L.v;
  end if;
  return -1;
end $$;

-- The score course (rooster-course.js): every 16 rows is a district with one river
-- (logs, lily pads, logs) in rows 5 to 10; grass never comes three rows in a row.
create or replace function cc.rs_river_row(seed bigint, r integer) returns integer language sql immutable set search_path = '' as $$
  select case when r % 16 between s and s + 2 then r % 16 - s else -1 end
  from (select 5 + floor(cc.hash01(seed, r / 16, 81) * 4::float8)::integer as s) x
$$;

create or replace function cc.rs_level(r integer) returns integer language sql immutable set search_path = '' as $$
  select case when r < 16 then r else 12 + r % 16 + least(40, (r / 16) * 3) end
$$;

create or replace function cc.rs_grass_draw(seed bigint, r integer) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if r <= 0 or cc.rs_river_row(seed, r) >= 0 or cc.rs_level(r) <= 2 then return false; end if;
  return cc.hash01(seed, r, 0) < 0.35::float8;
end $$;

create or replace function cc.rs_lane(seed bigint, r integer) returns cc.rs_lane language plpgsql immutable set search_path = '' as $$
declare L cc.rs_lane; lvl integer; water integer; f float8; q float8; b integer[] := '{}';
begin
  L.blocked := '{}';
  if r <= 0 then L.kind := 'start'; return L; end if;
  water := cc.rs_river_row(seed, r);
  if water >= 0 then
    L.kind := 'river';
    L.pads := water = 1;
    if L.pads then
      L.speed := 0; L.period := 2; L.width := 0.88;
      L.off := case when cc.hash01(seed, r, 4) < 0.5::float8 then 0 else 1 end;
    else
      L.speed := (case when cc.hash01(seed, r, 2) < 0.5::float8 then -1 else 1 end)::float8 * (0.6::float8 + cc.hash01(seed, r, 3) * 0.6::float8);
      L.period := 4; L.width := 2.5;
      L.off := cc.hash01(seed, r, 4) * 4::float8;
    end if;
    return L;
  end if;
  lvl := cc.rs_level(r);
  f := least(1::float8, lvl::float8 / 80::float8);
  q := case when cc.rs_grass_draw(seed, r - 1) and cc.rs_grass_draw(seed, r - 2)
    then 0.35::float8 + 0.65::float8 * cc.hash01(seed, r, 6) else cc.hash01(seed, r, 0) end;
  L.kind := case when lvl <= 2 then 'road' when q < 0.35::float8 then 'safe' when lvl >= 6 and q < 0.43::float8 then 'train' when q < 0.58::float8 then 'bus' else 'road' end;
  L.dir := case when cc.hash01(seed, r, 1) < 0.5::float8 then 1 else -1 end;
  if L.kind = 'safe' then
    for c in 0..8 loop
      if coalesce(array_length(b, 1), 0) < 3 and cc.hash01(seed, r, 10 + c) < 0.22::float8 then b := b || c; end if;
    end loop;
    L.blocked := b;
    return L;
  end if;
  if L.kind = 'train' then
    L.len := 14::float8;
    L.v := 16::float8 + 6::float8 * cc.hash01(seed, r, 3);
    L.p := L.v * (6::float8 + 5::float8 * cc.hash01(seed, r, 4));
  elsif L.kind = 'bus' then
    L.len := 2.6::float8 + 0.6::float8 * cc.hash01(seed, r, 2);
    L.v := (1.0::float8 + 1.0::float8 * cc.hash01(seed, r, 3)) * (1::float8 + 0.5::float8 * f);
    L.p := L.len + (4.2::float8 - 0.8::float8 * f) + 3.2::float8 * cc.hash01(seed, r, 4);
  else
    L.len := 1.0::float8 + 0.35::float8 * cc.hash01(seed, r, 2);
    L.v := (1.3::float8 + 1.6::float8 * cc.hash01(seed, r, 3)) * (1::float8 + 0.6::float8 * f);
    L.p := L.len + (3.8::float8 - 0.8::float8 * f) + 3.0::float8 * cc.hash01(seed, r, 4);
  end if;
  L.phase := cc.hash01(seed, r, 5) * L.p;
  return L;
end $$;

-- Replay a bet run ([[ms, move], ...]: 0 forward, 1 back, 2 left, 3 right) until the
-- rooster reaches row goal (rooster-course.js scoreReplay). A hop is in the air for 0.1 s and
-- can't be hit; it lands (early, if the next tap comes first) and only then does what's on
-- the tile count. hb, line and edge are the server's slightly kinder tolerances: rooster
-- half-width, red-line slack, log slack.
create or replace function cc.rs_replay(seed bigint, moves jsonb, end_ms bigint, goal integer, hb float8, line float8, edge float8) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  cur integer := 0; col integer := 4; landed float8 := 0; best integer := 0; tprev float8 := 0; t float8; m integer;
  land_at float8 := -1; touch float8;
  L cc.rs_lane; nl cc.rs_lane; at float8; why text; w float8; nr integer; nc integer; f float8;
  n integer := coalesce(jsonb_array_length(moves), 0);
begin
  for i in 0..n loop
    t := case when i < n then (moves -> i ->> 0)::float8 / 1000::float8 else end_ms::float8 / 1000::float8 end;
    if land_at >= 0 then
      -- the hop in the air touches down (early, if this tap came first)
      touch := least(t, land_at);
      L := cc.rs_lane(seed, cur);
      why := null;
      if touch > 8::float8 + ((cur + 1)::float8 + line) / 0.5::float8 then
        why := 'line';
      elsif L.kind = 'river' then
        f := L.off + L.speed * touch;
        if abs(col::float8 - (f + floor((col::float8 - f) / L.period + 0.5::float8) * L.period)) > L.width / 2::float8 + edge then why := 'river'; end if;
      elsif cc.rr_hit((L.kind, L.dir, L.len, L.v, L.p, L.phase, L.blocked)::cc.rr_lane, col, touch, touch, hb) >= 0 then
        why := L.kind;
      end if;
      if why is not null then
        return jsonb_build_object('alive', false, 'reached', false, 'score', best, 'row', cur, 'death_ms', floor(touch * 1000::float8 + 0.5::float8), 'cause', why);
      end if;
      best := greatest(best, cur);
      if best >= goal then return jsonb_build_object('alive', true, 'reached', true, 'score', best, 'row', cur); end if;
      land_at := -1; tprev := touch; landed := touch;
    end if;
    -- standing on the tile until t
    L := cc.rs_lane(seed, cur);
    at := -1; why := null;
    w := greatest(tprev, 8::float8 + ((cur + 1)::float8 + line) / 0.5::float8);
    if w <= t then at := w; why := 'line'; end if;
    if L.kind = 'river' then
      -- a log carries her; she drowns if it takes her past the edge of the course
      if L.speed <> 0 then
        w := greatest(tprev, landed + ((case when L.speed > 0 then 8.5::float8 + edge else -0.5::float8 - edge end) - col::float8) / L.speed);
        if w >= 0 and w <= t and (at < 0 or w < at) then at := w; why := 'river'; end if;
      end if;
    else
      w := cc.rr_hit((L.kind, L.dir, L.len, L.v, L.p, L.phase, L.blocked)::cc.rr_lane, col, tprev, t, hb);
      if w >= 0 and w <= t and (at < 0 or w < at) then at := w; why := L.kind; end if;
    end if;
    if at >= 0 then
      return jsonb_build_object('alive', false, 'reached', false, 'score', best, 'row', cur, 'death_ms', floor(at * 1000::float8 + 0.5::float8), 'cause', why);
    end if;
    exit when i = n;
    m := (moves -> i ->> 1)::integer;
    nr := cur;
    nc := floor(col::float8 + coalesce(L.speed, 0::float8) * greatest(0::float8, t - landed) + 0.5::float8)::integer;
    if m = 0 then nr := nr + 1; elsif m = 1 then nr := nr - 1; elsif m = 2 then nc := nc - 1; else nc := nc + 1; end if;
    if nr >= 0 and nc >= 0 and nc < 9 then
      nl := cc.rs_lane(seed, nr);
      if not (nc = any (nl.blocked)) then
        cur := nr; col := nc; land_at := t + 0.1::float8; landed := land_at;
      end if;
    end if;
    tprev := t;
  end loop;
  return jsonb_build_object('alive', true, 'reached', false, 'score', best, 'row', cur);
end $$;

create or replace function cc.rr_settle(pid uuid, won boolean, score integer, info text) returns jsonb language plpgsql volatile set search_path = '' as $$
declare r cc.rooster_runs; mult numeric; pay numeric; entry jsonb; p cc.players;
begin
  select * into r from cc.rooster_runs where player_id = pid for update;
  if not found then return null; end if;
  mult := case when won then cc.rr_target_mult(r.target) else 0 end;
  pay := round(r.bet * mult, 2);
  entry := cc.record(pid, 'rooster', r.bet, pay, info);
  p := cc.move(pid, pay);
  delete from cc.rooster_runs where player_id = pid;
  return jsonb_build_object('ok', true, 'mult', mult, 'payout', pay, 'score', score, 'target', r.target, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

-- Start a bet run aiming for row p_target (25, 50, 100 or 200).
create or replace function public.cc_rooster_start(p_token text, p_bet numeric, p_target integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); p cc.players; s bigint;
begin
  if pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  if cc.rr_target_mult(p_target) = 0 then return cc.err('bad_target'); end if;
  select * into p from cc.players where id = pid for update;
  -- An unfinished run is forfeited.
  perform cc.rr_settle(pid, false, 0, 'abandoned');
  select * into p from cc.players where id = pid;
  if p.balance < p_bet then return cc.err('funds'); end if;
  s := 1 + floor(cc.rand() * 2147483645)::bigint;
  insert into cc.rooster_runs (player_id, bet, seed, target, started_at) values (pid, p_bet, s, p_target, clock_timestamp());
  p := cc.move(pid, -p_bet);
  return jsonb_build_object('ok', true, 'seed', s, 'bet', p_bet, 'target', p_target, 'balance', p.balance, 'seq', p.seq);
end $$;

-- End a run. It pays only if the replay reaches the target row alive.
create or replace function public.cc_rooster_end(p_token text, p_moves jsonb, p_end_ms integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token); r cc.rooster_runs; el bigint; prev bigint := 0; mv jsonb; t bigint; m integer; res jsonb; score integer; out jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id = pid for update;
  select * into r from cc.rooster_runs where player_id = pid for update;
  if not found then return cc.err('no_round'); end if;
  el := floor(extract(epoch from (clock_timestamp() - r.started_at)) * 1000)::bigint;
  if p_moves is null or jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) > 6000 or p_end_ms is null then
    return cc.rr_settle(pid, false, 0, 'invalid run') || jsonb_build_object('alive', false, 'cause', 'invalid');
  end if;
  -- Times must run forward and can't be later than the server's own clock (plus slack).
  for mv in select value from jsonb_array_elements(p_moves) loop
    begin
      t := (mv ->> 0)::bigint;
      m := (mv ->> 1)::integer;
    exception when others then
      return cc.rr_settle(pid, false, 0, 'invalid run') || jsonb_build_object('alive', false, 'cause', 'invalid');
    end;
    if jsonb_typeof(mv) <> 'array' or t is null or m is null or t < prev or t > el + 2000 or m not between 0 and 3 then
      return cc.rr_settle(pid, false, 0, 'invalid run') || jsonb_build_object('alive', false, 'cause', 'invalid');
    end if;
    prev := t;
  end loop;
  if p_end_ms < prev or p_end_ms > el + 2000 then
    return cc.rr_settle(pid, false, 0, 'invalid run') || jsonb_build_object('alive', false, 'cause', 'invalid');
  end if;
  res := cc.rs_replay(r.seed, p_moves, p_end_ms, r.target, 0.23::float8, 0.1::float8, 0.05::float8);
  score := (res ->> 'score')::integer;
  if (res ->> 'reached')::boolean then
    out := cc.rr_settle(pid, true, score, 'reached row ' || r.target);
  else
    out := cc.rr_settle(pid, false, score, 'row ' || score || ' of ' || r.target || ' · ' || case coalesce(res ->> 'cause', '')
      when 'line' then 'caught by the red line' when 'river' then 'fell in the river' when 'train' then 'hit by a train'
      when 'bus' then 'hit by a bus' when 'road' then 'hit by a car' else 'run ended' end);
  end if;
  return out || jsonb_build_object('alive', (res ->> 'alive')::boolean, 'reached', (res ->> 'reached')::boolean, 'cause', res ->> 'cause', 'death_ms', res -> 'death_ms');
end $$;

-- ── Night Flight. The classic tap-to-flap loop at 30 frames a second (flight-course.js):
-- a 288 × 512 screen, the quay at 404.48, gates 52 wide with 100-pixel gaps, and the
-- bird's pixel masks (32 × 24, bit i of a row is column i) for its three wing frames.
create or replace function cc.fl_replay(seed bigint, start integer, flaps integer[], goal integer, frames integer) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  masks constant bigint[] := '{{0,192,984,918512,2035708,4165628,8372216,16777212,268435448,4294967288,2147483632,33554424,4194302,4194288,1048560,261824,64528,768,0,0,0,0,0,0},{0,0,0,917504,2031616,4161536,8355840,16748288,268435452,4294967288,2147483647,33554428,4194303,4194288,1048560,261824,64528,768,0,0,0,0,0,0},{0,0,0,917504,2031616,4161536,8355840,16744448,268419072,4294966272,2147483520,33554424,4194302,4194288,1048560,262080,65488,16320,8160,8160,576,800,256,0}}';
  wings constant integer[] := '{0,1,2,1}';
  y float8 := 244 + start; vy integer := -9; flapped boolean := false;
  wing integer := 0; fr integer := 0; lp integer := 0; score integer := 0; nxt integer := 2;
  gx integer[]; gtop integer[]; gpass boolean[];
  fi integer := 1; nflaps integer := coalesce(array_length(flaps, 1), 0);
  py float8; x0 integer; x1 integer; lo integer; hi integer; bits bigint; gm integer; n integer; lvl integer; step integer;
begin
  gx := array[488, 632];
  gtop := array[80 + floor(cc.hash01(seed, 0, 7) * 142::float8)::integer, 80 + floor(cc.hash01(seed, 1, 7) * 142::float8)::integer];
  gpass := array[false, false];
  for k in 0..frames - 1 loop
    -- a flap lands on this frame (above the ceiling it does nothing)
    if fi <= nflaps and flaps[fi] = k then
      fi := fi + 1;
      if y > -48::float8 then vy := -9; flapped := true; end if;
    end if;
    -- the quay
    if y + 18::float8 >= 404.48::float8 - 1::float8 then
      return jsonb_build_object('reached', false, 'crashed', true, 'score', score, 'frames', k + 1);
    end if;
    -- the gates, pixel by pixel: a 52-wide lip beside the gap, a 48-wide pier beyond it
    n := coalesce(array_length(gx, 1), 0);
    for j in 1..n loop
      if gx[j] < 89 and gx[j] + 52 > 57 then
        for rw in 0..23 loop
          bits := masks[fr + 1][rw + 1];
          continue when bits = 0;
          py := y + rw::float8 + 0.5::float8;
          continue when py >= gtop[j]::float8 and py < (gtop[j] + 100)::float8;
          if py >= (gtop[j] - 24)::float8 and py < (gtop[j] + 124)::float8 then x0 := gx[j]; x1 := gx[j] + 52;
          else x0 := gx[j] + 2; x1 := gx[j] + 50; end if;
          lo := greatest(0, x0 - 57); hi := least(31, x1 - 58);
          continue when lo > hi;
          if (bits & (((1::bigint << (hi + 1)) - 1) - ((1::bigint << lo) - 1))) <> 0 then
            return jsonb_build_object('reached', false, 'crashed', true, 'score', score, 'frames', k + 1);
          end if;
        end loop;
      end if;
    end loop;
    -- a point when the bird's centre (x = 73) reaches a gate's centre
    for j in 1..n loop
      gm := gx[j] + 26;
      if not gpass[j] and gm <= 73 then
        gpass[j] := true;
        score := score + 1;
        if score >= goal then return jsonb_build_object('reached', true, 'crashed', false, 'score', score, 'frames', k + 1); end if;
      end if;
    end loop;
    if (lp + 1) % 3 = 0 then wing := (wing + 1) % 4; fr := wings[wing + 1]; end if;
    lp := (lp + 1) % 30;
    if not flapped then
      if vy < 11 then vy := vy + 1; end if;
      -- falling, the bird gathers a little more speed: an extra nudge every sixth frame
      if vy > 0 and vy < 11 and k % 6 = 5 then vy := vy + 1; end if;
    end if;
    flapped := false;
    y := y + least(vy::float8, 404.48::float8 - y - 18::float8);
    -- the harbor speeds up gently with the score (flight-course.js stepFor)
    lvl := least(5, score / 10);
    step := 4 + case when lvl > 0 and k % (array[8, 6, 5, 4, 3])[lvl] = 0 then 1 else 0 end;
    for j in 1..n loop gx[j] := gx[j] - step; end loop;
    if n > 0 and n < 3 and gx[1] < 5 and gx[1] + step >= 5 then
      gx := gx || 298;
      gtop := gtop || (80 + floor(cc.hash01(seed, nxt, 7) * 142::float8)::integer);
      gpass := gpass || false;
      nxt := nxt + 1;
    end if;
    if coalesce(array_length(gx, 1), 0) > 0 and gx[1] < -52 then
      gx := gx[2:]; gtop := gtop[2:]; gpass := gpass[2:];
    end if;
  end loop;
  return jsonb_build_object('reached', false, 'crashed', false, 'score', score, 'frames', frames);
end $$;

create or replace function cc.fl_settle(pid uuid, won boolean, score integer, info text) returns jsonb language plpgsql volatile set search_path = '' as $$
declare r cc.flight_runs; mult numeric; pay numeric; entry jsonb; p cc.players;
begin
  select * into r from cc.flight_runs where player_id = pid for update;
  if not found then return null; end if;
  mult := case when won then cc.nf_target_mult(r.target) else 0 end;
  pay := round(r.bet * mult, 2);
  entry := cc.record(pid, 'flight', r.bet, pay, info);
  p := cc.move(pid, pay);
  delete from cc.flight_runs where player_id = pid;
  return jsonb_build_object('ok', true, 'mult', mult, 'payout', pay, 'score', score, 'target', r.target, 'balance', p.balance, 'seq', p.seq, 'entry', entry);
end $$;

-- Start a bet flight aiming to clear p_target gates (5, 10, 25 or 50).
create or replace function public.cc_flight_start(p_token text, p_bet numeric, p_target integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); p cc.players; s bigint;
begin
  if pid is null then return cc.err('auth'); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  if cc.nf_target_mult(p_target) = 0 then return cc.err('bad_target'); end if;
  select * into p from cc.players where id = pid for update;
  perform cc.fl_settle(pid, false, 0, 'abandoned');
  select * into p from cc.players where id = pid;
  if p.balance < p_bet then return cc.err('funds'); end if;
  s := 1 + floor(cc.rand() * 2147483645)::bigint;
  insert into cc.flight_runs (player_id, bet, target, seed, started_at) values (pid, p_bet, p_target, s, clock_timestamp());
  p := cc.move(pid, -p_bet);
  return jsonb_build_object('ok', true, 'seed', s, 'bet', p_bet, 'target', p_target, 'balance', p.balance, 'seq', p.seq);
end $$;

-- End a flight: p_start is the bob offset at take-off (-8..8), p_flaps the frames a flap
-- landed on, p_frames how many frames were flown. Frames can't outrun the server clock.
create or replace function public.cc_flight_end(p_token text, p_start integer, p_flaps jsonb, p_frames integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid := cc.auth(p_token); r cc.flight_runs; el bigint; flaps integer[] := '{}'; v jsonb; f integer; prev integer := -1; res jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id = pid for update;
  select * into r from cc.flight_runs where player_id = pid for update;
  if not found then return cc.err('no_round'); end if;
  el := floor(extract(epoch from (clock_timestamp() - r.started_at)) * 1000)::bigint;
  if p_start is null or p_start not between -8 and 8 or p_frames is null or p_frames < 0 or p_frames::numeric > el::numeric * 30 / 1000 + 90
    or p_flaps is null or jsonb_typeof(p_flaps) <> 'array' or jsonb_array_length(p_flaps) > p_frames + 1 then
    return cc.fl_settle(pid, false, 0, 'invalid flight') || jsonb_build_object('cause', 'invalid');
  end if;
  for v in select value from jsonb_array_elements(p_flaps) loop
    begin
      f := (v #>> '{}')::integer;
    exception when others then
      return cc.fl_settle(pid, false, 0, 'invalid flight') || jsonb_build_object('cause', 'invalid');
    end;
    if jsonb_typeof(v) <> 'number' or f is null or f <= prev or f >= p_frames then
      return cc.fl_settle(pid, false, 0, 'invalid flight') || jsonb_build_object('cause', 'invalid');
    end if;
    flaps := flaps || f;
    prev := f;
  end loop;
  res := cc.fl_replay(r.seed, p_start, flaps, r.target, p_frames);
  if (res ->> 'reached')::boolean then
    return cc.fl_settle(pid, true, (res ->> 'score')::integer, 'cleared ' || r.target || ' gates') || jsonb_build_object('reached', true, 'crashed', false);
  end if;
  return cc.fl_settle(pid, false, (res ->> 'score')::integer, (res ->> 'score') || ' of ' || r.target || ' gates')
    || jsonb_build_object('reached', false, 'crashed', (res ->> 'crashed')::boolean);
end $$;

-- ───────────────────────────── permissions ──────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'cc_signup(text,text)', 'cc_login(text,text)', 'cc_logout(text)', 'cc_me(text)', 'cc_redeem(text,text)',
    'cc_ad_reward(text)', 'cc_leaderboard(integer)', 'cc_rank(text)', 'cc_plinko(text,numeric,text,integer)',
    'cc_roulette(text,jsonb)', 'cc_slots(text,numeric)', 'cc_mines_start(text,numeric,integer)', 'cc_mines_reveal(text,integer)',
    'cc_mines_cashout(text)', 'cc_crash_start(text,numeric,numeric,integer)', 'cc_crash_cashout(text,numeric)', 'cc_crash_poll(text)',
    'cc_bj_deal(text,numeric)', 'cc_bj_act(text,text)',
    'cc_rooster_start(text,numeric,integer)', 'cc_rooster_end(text,jsonb,integer)',
    'cc_flight_start(text,numeric,integer)', 'cc_flight_end(text,integer,jsonb,integer)']
  loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;


-- Run after schema.sql. Additive and safe to reapply to an existing casino.
begin;

create table if not exists cc.case_battles (
  id uuid primary key,
  host_id uuid not null references cc.players(id),
  guest_id uuid references cc.players(id),
  visibility text not null check (visibility in ('public', 'private', 'bot')),
  state text not null check (state in ('waiting', 'running', 'complete', 'cancelled')),
  cases text[] not null check (cardinality(cases) = 3),
  pulls jsonb,
  totals integer[],
  receipts jsonb,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '10 minutes',
  started_at timestamptz,
  cancel_reason text,
  check (guest_id is null or guest_id <> host_id)
);
create index if not exists case_battles_host on cc.case_battles(host_id, created_at desc);
create index if not exists case_battles_guest on cc.case_battles(guest_id, created_at desc);
create index if not exists case_battles_lobby on cc.case_battles(created_at desc) where state = 'waiting' and visibility = 'public';
alter table cc.case_battles enable row level security;
-- Defaults preserve all existing 50-chip battles, including in-flight rooms.
alter table cc.case_battles add column if not exists host_bet numeric not null default 50 check (cc.valid_bet(host_bet));
alter table cc.case_battles add column if not exists guest_bet numeric not null default 50 check (cc.valid_bet(guest_bet));

create or replace function cc.case_valid(ids text[]) returns boolean
language sql immutable set search_path = '' as $$
  select ids is not null and cardinality(ids) = 3 and array_position(ids, null) is null
    and ids <@ array['after-hours','neon-vault','high-roller','dragonheart','starfall','leviathan']::text[]
$$;

create or replace function cc.case_draw(case_id text) returns integer
language plpgsql volatile set search_path = '' as $$
declare weights integer[]; roll double precision := cc.rand() * 100; i integer;
begin
  weights := case case_id when 'after-hours' then array[50,25,12,8,4,1]
    when 'neon-vault' then array[25,40,20,10,4,1] when 'high-roller' then array[75,5,5,5,7,3]
    when 'dragonheart' then array[75,5,5,5,7,3] when 'starfall' then array[25,40,20,10,4,1]
    when 'leviathan' then array[50,25,12,8,4,1] end;
  if weights is null then raise exception 'Unknown case'; end if;
  for i in 1..6 loop
    roll := roll - weights[i];
    if roll < 0 then return i - 1; end if;
  end loop;
  return 5;
end $$;

create or replace function cc.case_roll(ids text[]) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare result jsonb := '[]'; case_id text;
begin
  foreach case_id in array ids loop
    result := result || jsonb_build_array(jsonb_build_array(cc.case_draw(case_id), cc.case_draw(case_id)));
  end loop;
  return result;
end $$;

-- All operations acquire the battle before account locks, with accounts ordered
-- by ID. The locked state is the idempotency guard for refunds and settlement.
create or replace function cc.case_resolve(battle_id uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare b cc.case_battles; scores integer[] := array[0,0]; values integer[] := array[8,24,48,65,110,220];
  i integer; side integer; pid uuid; stake numeric; pay numeric; receipt jsonb; result_receipts jsonb := '[]';
begin
  select * into b from cc.case_battles where id = battle_id for update;
  if not found then return; end if;
  if b.state = 'waiting' and b.expires_at <= clock_timestamp() then
    perform 1 from cc.players where id = b.host_id for update;
    perform cc.move(b.host_id, b.host_bet);
    update cc.case_battles set state = 'cancelled', cancel_reason = 'expired' where id = b.id;
    return;
  end if;
  if b.state <> 'running' or clock_timestamp() < b.started_at + interval '18.6 seconds' then return; end if;
  perform 1 from cc.players where id in (b.host_id, b.guest_id) order by id for update;
  for i in 0..2 loop
    for side in 0..1 loop
      scores[side+1] := scores[side+1] + values[(b.pulls -> i ->> side)::integer + 1];
    end loop;
  end loop;
  for side in 0..1 loop
    pid := case side when 0 then b.host_id else b.guest_id end;
    if pid is null then result_receipts := result_receipts || '[null]'::jsonb; continue; end if;
    stake := case side when 0 then b.host_bet else b.guest_bet end;
    pay := case when scores[1] = scores[2] then stake when scores[side+1] > scores[2-side] then b.host_bet + b.guest_bet else 0 end;
    perform cc.move(pid, pay);
    receipt := cc.record(pid, 'cases', stake, pay,
      '3 cases · ' || scores[side+1] || ' to ' || scores[2-side] || case when b.visibility = 'bot' then ' · bot battle' else '' end);
    result_receipts := result_receipts || jsonb_build_array(receipt);
  end loop;
  update cc.case_battles set state = 'complete', totals = scores, receipts = result_receipts where id = b.id;
end $$;

create or replace function cc.case_reconcile(pid uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare bid uuid;
begin
  for bid in select id from cc.case_battles where (host_id = pid or guest_id = pid)
    and state in ('waiting','running') order by id loop
    perform cc.case_resolve(bid);
  end loop;
end $$;

create or replace function cc.case_view(b cc.case_battles, viewer uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare seat integer := case when viewer = b.host_id then 0 when viewer = b.guest_id then 1 else -1 end;
  visible_pulls jsonb := '[]'; i integer; host_name text; guest_name text;
begin
  select username into host_name from cc.players where id = b.host_id;
  select username into guest_name from cc.players where id = b.guest_id;
  for i in 0..2 loop
    visible_pulls := visible_pulls || jsonb_build_array(case when b.started_at is not null
      and clock_timestamp() >= b.started_at + i * interval '6.2 seconds' then b.pulls -> i else null end);
  end loop;
  return jsonb_build_object(
    'id', b.id, 'state', b.state, 'visibility', b.visibility, 'cases', b.cases,
    'entry', case when seat = 1 then b.guest_bet else b.host_bet end,
    'entries', jsonb_build_array(b.host_bet, case when b.guest_id is not null or b.visibility = 'bot' then b.guest_bet else null end),
    'pot', b.host_bet + case when b.guest_id is not null or b.visibility = 'bot' then b.guest_bet else 0 end,
    'created', floor(extract(epoch from b.created_at)*1000), 'expires', floor(extract(epoch from b.expires_at)*1000),
    'started', floor(extract(epoch from b.started_at)*1000), 'seat', seat,
    'players', jsonb_build_array(jsonb_build_object('name', host_name, 'bot', false),
      case when guest_name is not null or b.visibility = 'bot' then
        jsonb_build_object('name', coalesce(guest_name,'Rook'), 'bot', b.visibility = 'bot') else null end),
    'pulls', visible_pulls, 'totals', b.totals, 'cancel_reason', b.cancel_reason,
    'payout', case when b.state = 'complete' and seat >= 0 then (b.receipts -> seat ->> 'p')::numeric else null end,
    'receipt', case when b.state = 'complete' and seat >= 0 then b.receipts -> seat else null end);
end $$;

create or replace function cc.case_reply(b cc.case_battles, pid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'battle', cc.case_view(b,pid), 'balance', p.balance, 'seq', p.seq,
    'server_now', floor(extract(epoch from clock_timestamp())*1000)) from cc.players p where id = pid
$$;

create or replace function public.cc_cases_create(p_token text, p_request_id uuid, p_cases text[], p_visibility text, p_bet numeric default 50) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); p cc.players; b cc.case_battles; active uuid;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_request_id is null or not cc.case_valid(p_cases) or p_visibility is null or p_visibility not in ('public','private','bot') then return cc.err('bad_cases'); end if;
  perform cc.case_reconcile(pid);
  select * into p from cc.players where id = pid for update;
  select * into b from cc.case_battles where id = p_request_id;
  if found then
    if b.host_id <> pid then return cc.err('bad_request'); end if;
    return cc.case_reply(b,pid);
  end if;
  select id into active from cc.case_battles where (host_id = pid or guest_id = pid) and state in ('waiting','running') limit 1;
  if found then return cc.err('battle_active', jsonb_build_object('battle_id',active)); end if;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  if p.balance < p_bet then return cc.err('funds'); end if;
  insert into cc.case_battles(id,host_id,visibility,state,cases,host_bet,guest_bet,started_at,pulls) values
    (p_request_id,pid,p_visibility,case when p_visibility = 'bot' then 'running' else 'waiting' end,p_cases,p_bet,p_bet,
     case when p_visibility = 'bot' then clock_timestamp() + interval '3 seconds' else null end,
     case when p_visibility = 'bot' then cc.case_roll(p_cases) else null end) returning * into b;
  perform cc.move(pid,-p_bet);
  return cc.case_reply(b,pid);
end $$;

create or replace function public.cc_cases_join(p_token text, p_id uuid, p_bet numeric default 50) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); b cc.case_battles; balance numeric; active uuid;
begin
  if pid is null then return cc.err('auth'); end if;
  perform cc.case_resolve(p_id);
  select * into b from cc.case_battles where id = p_id for update;
  if not found then return cc.err('battle_missing'); end if;
  if pid in (b.host_id,b.guest_id) then return cc.case_reply(b,pid); end if;
  if b.state <> 'waiting' then return cc.err('battle_full'); end if;
  perform 1 from cc.players where id in (b.host_id,pid) order by id for update;
  select id into active from cc.case_battles where (host_id = pid or guest_id = pid) and state in ('waiting','running') limit 1;
  if found then return cc.err('battle_active',jsonb_build_object('battle_id',active)); end if;
  select p.balance into balance from cc.players p where id = pid;
  if not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  if balance < p_bet then return cc.err('funds'); end if;
  perform cc.move(pid,-p_bet);
  update cc.case_battles set guest_id = pid, guest_bet = p_bet, state = 'running', started_at = clock_timestamp() + interval '3 seconds',
    pulls = cc.case_roll(cases) where id = b.id returning * into b;
  return cc.case_reply(b,pid);
end $$;

create or replace function public.cc_cases_get(p_token text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); b cc.case_battles;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into b from cc.case_battles where id = p_id;
  if not found or (b.visibility <> 'public' and b.state <> 'waiting' and pid <> b.host_id and pid is distinct from b.guest_id) then return cc.err('battle_missing'); end if;
  perform cc.case_resolve(p_id);
  select * into b from cc.case_battles where id = p_id;
  return cc.case_reply(b,pid);
end $$;

create or replace function public.cc_cases_cancel(p_token text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); b cc.case_battles;
begin
  if pid is null then return cc.err('auth'); end if;
  select * into b from cc.case_battles where id = p_id for update;
  if not found or b.host_id <> pid then return cc.err('battle_missing'); end if;
  if b.state = 'cancelled' then return cc.case_reply(b,pid); end if;
  if b.state <> 'waiting' then return cc.err('battle_started'); end if;
  perform 1 from cc.players where id = pid for update;
  perform cc.move(pid,b.host_bet);
  update cc.case_battles set state = 'cancelled', cancel_reason = 'host' where id = b.id returning * into b;
  return cc.case_reply(b,pid);
end $$;

create or replace function public.cc_cases_list(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pid uuid := cc.auth(p_token); bid uuid; rooms jsonb; recent jsonb; active uuid; p cc.players;
begin
  if pid is null then return cc.err('auth'); end if;
  perform cc.case_reconcile(pid);
  select jsonb_agg(cc.case_view(b,pid) order by b.created_at desc) into rooms from
    (select * from cc.case_battles where visibility = 'public' and state = 'waiting' and expires_at > clock_timestamp() order by created_at desc limit 30) b;
  select jsonb_agg(cc.case_view(b,pid) order by b.created_at desc) into recent from
    (select * from cc.case_battles where host_id = pid or guest_id = pid order by created_at desc limit 12) b;
  select id into active from cc.case_battles where (host_id = pid or guest_id = pid) and state in ('waiting','running') limit 1;
  select * into p from cc.players where id = pid;
  return jsonb_build_object('ok',true,'rooms',coalesce(rooms,'[]'),'recent',coalesce(recent,'[]'),'active',active,
    'balance',p.balance,'seq',p.seq,'server_now',floor(extract(epoch from clock_timestamp())*1000));
end $$;

-- Remove the old overloads so PostgREST resolves optional wager arguments uniquely.
drop function if exists public.cc_cases_create(text,uuid,text[],text);
drop function if exists public.cc_cases_join(text,uuid);

do $$ declare f text;
begin
  foreach f in array array['cc_cases_create(text,uuid,text[],text,numeric)','cc_cases_join(text,uuid,numeric)',
    'cc_cases_get(text,uuid)','cc_cases_cancel(text,uuid)','cc_cases_list(text)'] loop
    execute format('revoke all on function public.%s from public',f);
    execute format('grant execute on function public.%s to anon, authenticated',f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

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


-- Preserve accepted version-1 runs; new clients request gentler version-2 physics.
begin;
alter table cc.duels add column if not exists chaos_physics integer not null default 1 check(chaos_physics in (1,2));
create or replace function cc.duel_reply(d cc.duels, v_pid uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('ok',true,'duel',cc.duel_view(d,v_pid) || case when d.game='chaos' then jsonb_build_object('physics',d.chaos_physics) else '{}'::jsonb end,
 'balance',p.balance,'seq',p.seq,'server_now',floor(extract(epoch from clock_timestamp())*1000)) from cc.players p where p.id=v_pid
$$;
create or replace function public.cc_chaos_duel_create(p_token text,p_bet numeric,p_id uuid,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels; r jsonb; fresh boolean;
begin
 if pid is null then return cc.err('auth'); end if;
 if p_physics is null or p_physics not in(1,2) then return cc.err('update_required'); end if;
 if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
 perform 1 from cc.players where id=pid for update;
 select * into d from cc.duels where id=p_id;
 fresh:=d.id is null;
 if not fresh then
  if d.host_id<>pid or d.game<>'chaos' or d.host_bet<>p_bet or d.chaos_physics<>p_physics then return cc.err('duel_missing'); end if;
  return cc.duel_reply(cc.duel_sweep(p_id),pid);
 end if;
 r:=public.cc_chaos_duel_create(p_token,p_bet,p_id);
 if not coalesce((r->>'ok')::boolean,false) then return r; end if;
 if fresh then update cc.duels set chaos_physics=p_physics where id=p_id returning * into d;
 else select * into d from cc.duels where id=p_id; end if;
 return cc.duel_reply(d,pid);
end $$;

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
  if d.chaos_physics>1 then return cc.err('update_required'); end if;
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

create or replace function public.cc_chaos_duel_join(p_token text,p_id uuid,p_bet numeric,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels;
begin
 if pid is null then return cc.err('auth'); end if;
 select * into d from cc.duels where id=p_id;
 if d.id is null or d.game<>'chaos' then return cc.err('duel_missing'); end if;
 if p_physics is null or p_physics not in(1,2) or p_physics<d.chaos_physics then return cc.err('update_required'); end if;
 if d.guest_id=pid and d.guest_bet<>p_bet then return cc.err('bad_bet'); end if;
 return public.cc_duel_join(p_token,p_id,p_bet);
end $$;

create or replace function public.cc_chaos_duel_join(p_token text,p_id uuid,p_bet numeric) returns jsonb
language sql volatile security definer set search_path='' as $$ select public.cc_chaos_duel_join(p_token,p_id,p_bet,1) $$;

create or replace function public.cc_solo_lobby(p_token text,p_game text,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); k text; baseline integer; ref integer; samples integer; v_terms jsonb; active_id uuid; offers jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_game is null or p_game not in ('pulse','hoop','flight','rooster','chaos') then return cc.err('bad_game'); end if;
  if p_physics is null or p_physics not in(1,2) then return cc.err('update_required'); end if;
  perform 1 from cc.players where id=pid for update;
  baseline:=case p_game when 'chaos' then 200 when 'pulse' then 600 when 'hoop' then 10 when 'flight' then 10 else 20 end;
  -- Only this mode's last 20 positive, server-verified scores influence future offers.
  select greatest(baseline,coalesce(ceil(percentile_cont(.75) within group(order by score))::integer,baseline)),count(*)
    into ref,samples from (select score from cc.solo_rounds where player_id=pid and game=p_game and score>0 order by completed_at desc limit 20) q;
  foreach k in array array['blitz','streak'] loop
    v_terms:=jsonb_build_object('version',1,'physics',case when p_game='chaos' then p_physics when p_game='hoop' then 2 else 1 end,'reference',ref,'samples',samples,
      'rounds',case when k='blitz' then 1 else 3 end,'maxMult',3,
      'targets',case when k='streak' then jsonb_build_array(ceil(ref*.60),ceil(ref*.75),ceil(ref*.90)) else '[]'::jsonb end,
      'ladder',case when k='blitz' then jsonb_build_array(
        jsonb_build_object('score',ceil(ref*.35),'mult',.5),jsonb_build_object('score',ceil(ref*.65),'mult',1),
        jsonb_build_object('score',ref,'mult',2),jsonb_build_object('score',ceil(ref*1.35),'mult',3)) else '[]'::jsonb end);
    insert into cc.solo_offers(player_id,game,kind,terms,expires_at) values(pid,p_game,k,v_terms,clock_timestamp()+interval '10 minutes')
    on conflict(player_id,game,kind) do update set id=extensions.gen_random_uuid(),terms=excluded.terms,expires_at=excluded.expires_at
      where cc.solo_offers.expires_at<clock_timestamp() or (p_game='chaos' and (cc.solo_offers.terms->>'physics')::integer<>p_physics);
  end loop;
  select jsonb_object_agg(kind,jsonb_build_object('id',id,'kind',kind,'terms',terms,'expires',floor(extract(epoch from expires_at)*1000))) into offers
    from cc.solo_offers where player_id=pid and game=p_game;
  select id into active_id from cc.solo_series where player_id=pid and game=p_game and state in ('ready','playing');
  return jsonb_build_object('ok',true,'offers',offers,'active',case when active_id is null then null else cc.solo_reply(active_id,pid)->'series' end);
end $$;

create or replace function public.cc_solo_enter(p_token text,p_offer uuid,p_bet numeric,p_id uuid,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); p cc.players; o cc.solo_offers; existing cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_physics is null or p_physics not in(1,2) then return cc.err('update_required'); end if;
  if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id=pid for update;
  select * into existing from cc.solo_series where id=p_id;
  if existing.id is not null then
    if existing.player_id<>pid then return cc.err('solo_missing'); end if;
    if existing.game='chaos' and (existing.terms->>'physics')::integer>p_physics then return cc.err('update_required'); end if;
    return cc.solo_reply(existing.id,pid);
  end if;
  select * into o from cc.solo_offers where id=p_offer and player_id=pid;
  if o.id is null or o.expires_at<clock_timestamp() then return cc.err('offer_expired'); end if;
  if o.game='chaos' and (o.terms->>'physics')::integer>p_physics then return cc.err('update_required'); end if;
  if exists(select 1 from cc.solo_series where player_id=pid and game=o.game and state in ('ready','playing')) then return cc.err('solo_active'); end if;
  if p.balance<p_bet then return cc.err('funds'); end if;
  insert into cc.solo_series(id,player_id,game,kind,bet,terms) values(p_id,pid,o.game,o.kind,p_bet,o.terms);
  perform cc.move(pid,-p_bet);
  delete from cc.solo_offers where player_id=pid and game=o.game;
  return cc.solo_reply(p_id,pid);
end $$;

create or replace function public.cc_solo_enter(p_token text,p_offer uuid,p_bet numeric,p_id uuid) returns jsonb
language sql volatile security definer set search_path='' as $$ select public.cc_solo_enter(p_token,p_offer,p_bet,p_id,1) $$;

create or replace function public.cc_solo_next(p_token text,p_id uuid,p_round integer,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  if p_physics is null or p_physics not in(1,2) or (s.game='chaos' and (s.terms->>'physics')::integer>p_physics) then return cc.err('update_required'); end if;
  if p_round is null or p_round<1 then return cc.err('bad_round'); end if;
  -- A retried request never creates the following round, even after the original is settled.
  if p_round<=s.round_index then return cc.solo_reply(s.id,pid); end if;
  if s.state<>'ready' or p_round<>s.round_index+1 or p_round>(s.terms->>'rounds')::integer then return cc.err('bad_round'); end if;
  insert into cc.solo_rounds(series_id,number,player_id,game,seed)
    values(s.id,p_round,pid,s.game,1+floor(cc.rand()*2147483645)::bigint);
  update cc.solo_series set state='playing',round_index=p_round where id=s.id;
  return cc.solo_reply(s.id,pid);
end $$;

create or replace function public.cc_solo_next(p_token text,p_id uuid,p_round integer) returns jsonb
language sql volatile security definer set search_path='' as $$ select public.cc_solo_next(p_token,p_id,p_round,1) $$;

revoke all on function public.cc_chaos_duel_create(text,numeric,uuid,integer) from public;
grant execute on function public.cc_chaos_duel_create(text,numeric,uuid,integer) to anon,authenticated;

revoke all on function public.cc_chaos_duel_join(text,uuid,numeric,integer) from public;
grant execute on function public.cc_chaos_duel_join(text,uuid,numeric,integer) to anon,authenticated;

revoke all on function public.cc_chaos_duel_join(text,uuid,numeric) from public;
grant execute on function public.cc_chaos_duel_join(text,uuid,numeric) to anon,authenticated;

revoke all on function public.cc_solo_lobby(text,text,integer) from public;
grant execute on function public.cc_solo_lobby(text,text,integer) to anon,authenticated;

revoke all on function public.cc_solo_enter(text,uuid,numeric,uuid,integer) from public;
grant execute on function public.cc_solo_enter(text,uuid,numeric,uuid,integer) to anon,authenticated;

revoke all on function public.cc_solo_enter(text,uuid,numeric,uuid) from public;
grant execute on function public.cc_solo_enter(text,uuid,numeric,uuid) to anon,authenticated;

revoke all on function public.cc_solo_next(text,uuid,integer,integer) from public;
grant execute on function public.cc_solo_next(text,uuid,integer,integer) to anon,authenticated;

revoke all on function public.cc_solo_next(text,uuid,integer) from public;
grant execute on function public.cc_solo_next(text,uuid,integer) to anon,authenticated;

notify pgrst,'reload schema';
commit;


-- Version 4 adds 15% lighter gravity and larger projectiles; preserve accepted versions 1–3.
-- Apply after chaos-v2.sql (version-3 installations are also supported).
begin;
alter table cc.duels drop constraint duels_chaos_physics_check;
alter table cc.duels add constraint duels_chaos_physics_check check(chaos_physics in (1,2,3,4));

create or replace function public.cc_chaos_duel_create(p_token text,p_bet numeric,p_id uuid,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels; r jsonb; fresh boolean;
begin
 if pid is null then return cc.err('auth'); end if;
 if p_physics is null or p_physics not in(1,2,3,4) then return cc.err('update_required'); end if;
 if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
 perform 1 from cc.players where id=pid for update;
 select * into d from cc.duels where id=p_id;
 fresh:=d.id is null;
 if not fresh then
  if d.host_id<>pid or d.game<>'chaos' or d.host_bet<>p_bet or d.chaos_physics<>p_physics then return cc.err('duel_missing'); end if;
  return cc.duel_reply(cc.duel_sweep(p_id),pid);
 end if;
 r:=public.cc_chaos_duel_create(p_token,p_bet,p_id);
 if not coalesce((r->>'ok')::boolean,false) then return r; end if;
 if fresh then update cc.duels set chaos_physics=p_physics where id=p_id returning * into d;
 else select * into d from cc.duels where id=p_id; end if;
 return cc.duel_reply(d,pid);
end $$;

create or replace function public.cc_chaos_duel_join(p_token text,p_id uuid,p_bet numeric,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); d cc.duels;
begin
 if pid is null then return cc.err('auth'); end if;
 select * into d from cc.duels where id=p_id;
 if d.id is null or d.game<>'chaos' then return cc.err('duel_missing'); end if;
 if p_physics is null or p_physics not in(1,2,3,4) or p_physics<d.chaos_physics then return cc.err('update_required'); end if;
 if d.guest_id=pid and d.guest_bet<>p_bet then return cc.err('bad_bet'); end if;
 return public.cc_duel_join(p_token,p_id,p_bet);
end $$;

create or replace function public.cc_solo_lobby(p_token text,p_game text,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); k text; baseline integer; ref integer; samples integer; v_terms jsonb; active_id uuid; offers jsonb;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_game is null or p_game not in ('pulse','hoop','flight','rooster','chaos') then return cc.err('bad_game'); end if;
  if p_physics is null or p_physics not in(1,2,3,4) then return cc.err('update_required'); end if;
  perform 1 from cc.players where id=pid for update;
  baseline:=case p_game when 'chaos' then 200 when 'pulse' then 600 when 'hoop' then 10 when 'flight' then 10 else 20 end;
  -- Only this mode's last 20 positive, server-verified scores influence future offers.
  select greatest(baseline,coalesce(ceil(percentile_cont(.75) within group(order by score))::integer,baseline)),count(*)
    into ref,samples from (select score from cc.solo_rounds where player_id=pid and game=p_game and score>0 order by completed_at desc limit 20) q;
  foreach k in array array['blitz','streak'] loop
    v_terms:=jsonb_build_object('version',1,'physics',case when p_game='chaos' then p_physics when p_game='hoop' then 2 else 1 end,'reference',ref,'samples',samples,
      'rounds',case when k='blitz' then 1 else 3 end,'maxMult',3,
      'targets',case when k='streak' then jsonb_build_array(ceil(ref*.60),ceil(ref*.75),ceil(ref*.90)) else '[]'::jsonb end,
      'ladder',case when k='blitz' then jsonb_build_array(
        jsonb_build_object('score',ceil(ref*.35),'mult',.5),jsonb_build_object('score',ceil(ref*.65),'mult',1),
        jsonb_build_object('score',ref,'mult',2),jsonb_build_object('score',ceil(ref*1.35),'mult',3)) else '[]'::jsonb end);
    insert into cc.solo_offers(player_id,game,kind,terms,expires_at) values(pid,p_game,k,v_terms,clock_timestamp()+interval '10 minutes')
    on conflict(player_id,game,kind) do update set id=extensions.gen_random_uuid(),terms=excluded.terms,expires_at=excluded.expires_at
      where cc.solo_offers.expires_at<clock_timestamp() or (p_game='chaos' and (cc.solo_offers.terms->>'physics')::integer<>p_physics);
  end loop;
  select jsonb_object_agg(kind,jsonb_build_object('id',id,'kind',kind,'terms',terms,'expires',floor(extract(epoch from expires_at)*1000))) into offers
    from cc.solo_offers where player_id=pid and game=p_game;
  select id into active_id from cc.solo_series where player_id=pid and game=p_game and state in ('ready','playing');
  return jsonb_build_object('ok',true,'offers',offers,'active',case when active_id is null then null else cc.solo_reply(active_id,pid)->'series' end);
end $$;

create or replace function public.cc_solo_enter(p_token text,p_offer uuid,p_bet numeric,p_id uuid,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); p cc.players; o cc.solo_offers; existing cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  if p_physics is null or p_physics not in(1,2,3,4) then return cc.err('update_required'); end if;
  if p_id is null or not cc.valid_bet(p_bet) then return cc.err('bad_bet'); end if;
  select * into p from cc.players where id=pid for update;
  select * into existing from cc.solo_series where id=p_id;
  if existing.id is not null then
    if existing.player_id<>pid then return cc.err('solo_missing'); end if;
    if existing.game='chaos' and (existing.terms->>'physics')::integer>p_physics then return cc.err('update_required'); end if;
    return cc.solo_reply(existing.id,pid);
  end if;
  select * into o from cc.solo_offers where id=p_offer and player_id=pid;
  if o.id is null or o.expires_at<clock_timestamp() then return cc.err('offer_expired'); end if;
  if o.game='chaos' and (o.terms->>'physics')::integer>p_physics then return cc.err('update_required'); end if;
  if exists(select 1 from cc.solo_series where player_id=pid and game=o.game and state in ('ready','playing')) then return cc.err('solo_active'); end if;
  if p.balance<p_bet then return cc.err('funds'); end if;
  insert into cc.solo_series(id,player_id,game,kind,bet,terms) values(p_id,pid,o.game,o.kind,p_bet,o.terms);
  perform cc.move(pid,-p_bet);
  delete from cc.solo_offers where player_id=pid and game=o.game;
  return cc.solo_reply(p_id,pid);
end $$;

create or replace function public.cc_solo_next(p_token text,p_id uuid,p_round integer,p_physics integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=cc.auth(p_token); s cc.solo_series;
begin
  if pid is null then return cc.err('auth'); end if;
  perform 1 from cc.players where id=pid for update;
  select * into s from cc.solo_series where id=p_id and player_id=pid for update;
  if s.id is null then return cc.err('solo_missing'); end if;
  if p_physics is null or p_physics not in(1,2,3,4) or (s.game='chaos' and (s.terms->>'physics')::integer>p_physics) then return cc.err('update_required'); end if;
  if p_round is null or p_round<1 then return cc.err('bad_round'); end if;
  -- A retried request never creates the following round, even after the original is settled.
  if p_round<=s.round_index then return cc.solo_reply(s.id,pid); end if;
  if s.state<>'ready' or p_round<>s.round_index+1 or p_round>(s.terms->>'rounds')::integer then return cc.err('bad_round'); end if;
  insert into cc.solo_rounds(series_id,number,player_id,game,seed)
    values(s.id,p_round,pid,s.game,1+floor(cc.rand()*2147483645)::bigint);
  update cc.solo_series set state='playing',round_index=p_round where id=s.id;
  return cc.solo_reply(s.id,pid);
end $$;

notify pgrst,'reload schema';
commit;
