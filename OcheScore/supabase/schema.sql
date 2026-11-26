-- OcheScore: initial Supabase schema
-- Run this in Supabase SQL Editor after creating a project.
create extension if not exists pgcrypto;

create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  venue text,
  event_date date,
  format text not null default 'Knockout',
  starting_score integer not null default 501,
  out_mode text not null default 'Double out',
  legs_to_play integer not null default 5,
  group_size integer not null default 4,
  status text not null default 'draft',
  created_at timestamptz not null default now()
);

alter table public.tournaments
add column if not exists group_size integer not null default 4;

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  display_name text not null,
  nickname text,
  seed integer,
  created_at timestamptz not null default now()
);

create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  board_number integer not null,
  pairing_token text not null unique default encode(gen_random_bytes(12),'hex'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique(tournament_id, board_number)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  board_id uuid references public.boards(id) on delete set null,
  round_name text not null default 'Round 1',
  player1_id uuid references public.players(id),
  player2_id uuid references public.players(id),
  score1 integer not null default 501,
  score2 integer not null default 501,
  legs1 integer not null default 0,
  legs2 integer not null default 0,
  status text not null default 'queued',
  winner_id uuid references public.players(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.match_visits (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_number smallint not null check (player_number in (1,2)),
  score integer not null check (score between 0 and 180),
  score_before integer not null,
  score_after integer not null,
  is_bust boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.tournaments enable row level security;
alter table public.players enable row level security;
alter table public.boards enable row level security;
alter table public.matches enable row level security;
alter table public.match_visits enable row level security;

-- Organisers can manage only tournaments they own.
create policy "owners manage tournaments" on public.tournaments for all
using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "owners manage players" on public.players for all
using (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()))
with check (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()));

create policy "owners manage boards" on public.boards for all
using (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()))
with check (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()));

create policy "owners manage matches" on public.matches for all
using (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()))
with check (exists(select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=auth.uid()));

create policy "owners read visits" on public.match_visits for select
using (exists(select 1 from public.matches m join public.tournaments t on t.id=m.tournament_id where m.id=match_id and t.owner_id=auth.uid()));

-- IMPORTANT: tablet writes should be performed through a Supabase Edge Function
-- that validates the board pairing token. Do not expose service_role keys in the browser.
-- Add matches to Supabase Realtime publication:
alter publication supabase_realtime add table public.matches;
