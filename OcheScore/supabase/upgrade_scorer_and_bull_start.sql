-- OcheScore: per-board scorer assignment and bull-up leg starts.
-- Run this entire file once in Supabase SQL Editor.

alter table public.boards
  add column if not exists scorer_name text;

alter table public.matches
  add column if not exists leg_starter smallint
  check (leg_starter in (1,2));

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
    'scorer_name', b.scorer_name,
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
    'leg_starter', m.leg_starter,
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

create or replace function public.set_board_bull_winner(p_token text, p_player_number smallint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_board public.boards%rowtype;
  v_match public.matches%rowtype;
begin
  if p_player_number is null or p_player_number not in (1,2) then
    raise exception 'Choose player 1 or player 2';
  end if;
  select * into v_board from public.boards where pairing_token=p_token and enabled=true;
  if not found then raise exception 'This board pairing code is invalid or disabled'; end if;
  select * into v_match from public.matches
    where board_id=v_board.id and status in ('queued','live')
    order by updated_at limit 1 for update;
  if not found then raise exception 'No active match is assigned to this board'; end if;
  if v_match.player1_id is null or v_match.player2_id is null then
    raise exception 'Both players must be assigned before starting the match';
  end if;
  if v_match.leg_starter is not null then
    raise exception 'The bull winner has already been selected for this match';
  end if;
  update public.matches
    set leg_starter=p_player_number, turn_number=p_player_number,
        status='live', updated_at=now()
    where id=v_match.id;
  return public.get_board_match(p_token);
end;
$$;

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
  v_next_starter smallint;
  v_message text := 'Visit recorded';
begin
  if p_score is null or p_score < 0 or p_score > 180 then
    raise exception 'Score must be between 0 and 180';
  end if;
  select * into v_board from public.boards where pairing_token=p_token and enabled=true;
  if not found then raise exception 'This board pairing code is invalid or disabled'; end if;
  select * into v_match from public.matches
    where board_id=v_board.id and status in ('queued','live')
    order by updated_at limit 1 for update;
  if not found then raise exception 'No active match is assigned to this board'; end if;
  if v_match.player1_id is null or v_match.player2_id is null then
    raise exception 'Both players must be assigned before scoring';
  end if;
  if v_match.leg_starter is null then
    raise exception 'Select who won the bull before entering scores';
  end if;
  select * into v_tournament from public.tournaments where id=v_match.tournament_id;
  v_player_number := coalesce(v_match.turn_number, v_match.leg_starter);
  v_player_id := case when v_player_number=1 then v_match.player1_id else v_match.player2_id end;
  v_before := case when v_player_number=1 then v_match.score1 else v_match.score2 end;
  v_after := v_before-p_score;
  if v_after < 0 or v_after=1 or (v_after=0 and v_tournament.out_mode <> 'Straight out' and not v_checkout_valid) then
    v_bust := true;
    v_after := v_before;
  end if;
  insert into public.match_visits(match_id,player_number,score,score_before,score_after,is_bust)
  values(v_match.id,v_player_number,p_score,v_before,v_after,v_bust);
  v_legs1 := v_match.legs1;
  v_legs2 := v_match.legs2;
  v_winner := null;
  if not v_bust and v_after=0 then
    if v_player_number=1 then v_legs1:=v_legs1+1; else v_legs2:=v_legs2+1; end if;
    v_target := greatest(1,ceil(v_tournament.legs_to_play::numeric/2)::integer);
    if v_legs1>=v_target then v_winner:=v_match.player1_id;
    elsif v_legs2>=v_target then v_winner:=v_match.player2_id;
    end if;
    if v_winner is not null then
      update public.matches
        set legs1=v_legs1,legs2=v_legs2,status='completed',winner_id=v_winner,updated_at=now()
        where id=v_match.id;
      if v_match.next_match_id is not null then
        if v_match.next_slot=1 then
          update public.matches set player1_id=v_winner,status='queued' where id=v_match.next_match_id;
        else
          update public.matches set player2_id=v_winner,status='queued' where id=v_match.next_match_id;
        end if;
      end if;
      v_message := 'Match complete — winner advanced';
    else
      -- The next leg starts with the player who did NOT start the previous leg.
      v_next_starter := case when v_match.leg_starter=1 then 2 else 1 end;
      update public.matches
        set score1=v_tournament.starting_score, score2=v_tournament.starting_score,
            legs1=v_legs1, legs2=v_legs2,
            leg_starter=v_next_starter, turn_number=v_next_starter,
            status='live', updated_at=now()
        where id=v_match.id;
      v_message := 'Leg won — scores reset; the other player starts the next leg';
    end if;
  else
    update public.matches
      set score1=case when v_player_number=1 then v_after else score1 end,
          score2=case when v_player_number=2 then v_after else score2 end,
          turn_number=case when v_player_number=1 then 2 else 1 end,
          status='live', updated_at=now()
      where id=v_match.id;
    if v_bust then v_message:='Bust — score unchanged'; end if;
  end if;
  return jsonb_build_object('message',v_message) || coalesce(public.get_board_match(p_token),'{}'::jsonb);
end;
$$;

revoke all on function public.get_board_match(text) from public;
revoke all on function public.set_board_bull_winner(text,smallint) from public;
revoke all on function public.submit_board_visit(text,integer,boolean) from public;
grant execute on function public.get_board_match(text) to anon, authenticated;
grant execute on function public.set_board_bull_winner(text,smallint) to anon, authenticated;
grant execute on function public.submit_board_visit(text,integer,boolean) to anon, authenticated;
