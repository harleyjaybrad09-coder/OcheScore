-- Run once in Supabase SQL Editor after the original schema.sql.
-- Adds persistent knockout progression and secure tablet scoring.

alter table public.matches add column if not exists next_match_id uuid references public.matches(id) on delete set null;
alter table public.matches add column if not exists next_slot smallint check (next_slot in (1,2));
alter table public.matches add column if not exists turn_number smallint not null default 1 check (turn_number in (1,2));

-- Ensure organiser permissions are present for event data.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.tournaments, public.players, public.boards, public.matches to authenticated;
grant select on public.match_visits to authenticated;

-- The kiosk is not signed in. These SECURITY DEFINER RPCs expose only the match
-- assigned to a valid, enabled board token; do not expose a service-role key.
create or replace function public.get_board_match(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  select jsonb_build_object(
    'match_id', m.id,
    'board_number', b.board_number,
    'round_name', m.round_name,
    'tournament_name', t.name,
    'starting_score', t.starting_score,
    'out_mode', t.out_mode,
    'player1_name', p1.display_name,
    'player2_name', p2.display_name,
    'score1', m.score1,
    'score2', m.score2,
    'legs1', m.legs1,
    'legs2', m.legs2,
    'turn_number', m.turn_number,
    'status', m.status
  ) into result
  from public.boards b
  join public.matches m on m.board_id=b.id and m.status in ('queued','live')
  join public.tournaments t on t.id=m.tournament_id
  left join public.players p1 on p1.id=m.player1_id
  left join public.players p2 on p2.id=m.player2_id
  where b.pairing_token=p_token and b.enabled=true
  order by m.updated_at
  limit 1;
  return result;
end;
$$;

drop function if exists public.submit_board_visit(text,integer);
create or replace function public.submit_board_visit(p_token text, p_score integer, p_checkout_valid boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_board public.boards%rowtype;
  v_match public.matches%rowtype;
  v_tournament public.tournaments%rowtype;
  v_player_id uuid;
  v_before integer;
  v_after integer;
  v_player_number smallint;
  v_bust boolean := false;
  v_checkout_valid boolean := coalesce(p_checkout_valid,false);
  v_legs1 integer;
  v_legs2 integer;
  v_winner uuid;
  v_target integer;
  v_message text := 'Visit recorded';
begin
  if p_score is null or p_score < 0 or p_score > 180 then
    raise exception 'Score must be between 0 and 180';
  end if;
  select * into v_board from public.boards where pairing_token=p_token and enabled=true;
  if not found then raise exception 'This board pairing code is invalid or disabled'; end if;
  select * into v_match from public.matches where board_id=v_board.id and status in ('queued','live') order by updated_at limit 1 for update;
  if not found then raise exception 'No active match is assigned to this board'; end if;
  if v_match.player1_id is null or v_match.player2_id is null then raise exception 'Both players must be assigned before scoring'; end if;
  select * into v_tournament from public.tournaments where id=v_match.tournament_id;
  v_player_number := coalesce(v_match.turn_number,1);
  v_player_id := case when v_player_number=1 then v_match.player1_id else v_match.player2_id end;
  v_before := case when v_player_number=1 then v_match.score1 else v_match.score2 end;
  v_after := v_before-p_score;
  -- Bust rules: cannot go below zero or leave one. For double/master out, the scorer
  -- confirms the final dart type because the tablet records a visit total, not dart-by-dart data.
  if v_after < 0 or v_after=1 or (v_after=0 and v_tournament.out_mode <> 'Straight out' and not v_checkout_valid) then v_bust := true; v_after := v_before; end if;
  insert into public.match_visits(match_id,player_number,score,score_before,score_after,is_bust)
  values(v_match.id,v_player_number,p_score,v_before,v_after,v_bust);
  v_legs1 := v_match.legs1; v_legs2 := v_match.legs2; v_winner := null;
  if not v_bust and v_after=0 then
    if v_player_number=1 then v_legs1:=v_legs1+1; else v_legs2:=v_legs2+1; end if;
    v_target := greatest(1,ceil(v_tournament.legs_to_play::numeric/2)::integer);
    if v_legs1>=v_target then v_winner:=v_match.player1_id; elsif v_legs2>=v_target then v_winner:=v_match.player2_id; end if;
    if v_winner is not null then
      update public.matches set legs1=v_legs1,legs2=v_legs2,status='completed',winner_id=v_winner,updated_at=now() where id=v_match.id;
      if v_match.next_match_id is not null then
        if v_match.next_slot=1 then update public.matches set player1_id=v_winner,status='queued' where id=v_match.next_match_id;
        else update public.matches set player2_id=v_winner,status='queued' where id=v_match.next_match_id; end if;
      end if;
      v_message := 'Match complete — winner advanced';
    else
      update public.matches set score1=v_tournament.starting_score,score2=v_tournament.starting_score,legs1=v_legs1,legs2=v_legs2,turn_number=case when v_player_number=1 then 2 else 1 end,status='live',updated_at=now() where id=v_match.id;
      v_message := 'Leg won — scores reset';
    end if;
  else
    update public.matches set score1=case when v_player_number=1 then v_after else score1 end,
      score2=case when v_player_number=2 then v_after else score2 end,
      turn_number=case when v_player_number=1 then 2 else 1 end,
      status='live',updated_at=now() where id=v_match.id;
    if v_bust then v_message:='Bust — score unchanged'; end if;
  end if;
  return jsonb_build_object('message',v_message) || coalesce(public.get_board_match(p_token),'{}'::jsonb);
end;
$$;

revoke all on function public.get_board_match(text) from public;
revoke all on function public.submit_board_visit(text,integer,boolean) from public;
grant execute on function public.get_board_match(text) to anon, authenticated;
grant execute on function public.submit_board_visit(text,integer,boolean) to anon, authenticated;

-- Add configurable group size for Groups + knockout tournaments.
-- Run this in Supabase SQL Editor before creating a new Groups + knockout event.
alter table public.tournaments
add column if not exists group_size integer not null default 4;

