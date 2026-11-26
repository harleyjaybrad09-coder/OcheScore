-- Add configurable group size for Groups + knockout tournaments.
-- Run this in Supabase SQL Editor before creating a new Groups + knockout event.
alter table public.tournaments
add column if not exists group_size integer not null default 4;

