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
