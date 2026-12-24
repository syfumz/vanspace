-- Optional Supabase PostgreSQL schema for VANSPACE
-- The app runs out of the box using the built-in Express + WebSocket authoritative backend.
-- To migrate persistence to Supabase, execute this SQL inside your Supabase SQL Editor
-- and configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server environment secrets.

create table if not exists public.users (
  id text primary key,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id text primary key references public.users(id) on delete cascade,
  nickname text not null default 'Traveler',
  updated_at timestamptz not null default now()
);

create table if not exists public.characters (
  user_id text primary key references public.users(id) on delete cascade,
  hair_style text not null default 'wavy',
  hair_color text not null default '#2c1f18',
  skin_color text not null default '#e0b898',
  outfit_style text not null default 'sweater',
  outfit_color text not null default '#b8603a',
  pants_color text not null default '#2c3038',
  shoe_color text not null default '#d9d2c7',
  accessory text not null default 'headphones',
  updated_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  type text not null check (type in ('private', 'public')),
  description text not null default '',
  host_id text not null,
  time_of_day text not null default 'night' check (time_of_day in ('day', 'evening', 'night')),
  tv_state jsonb not null default '{}'::jsonb,
  radio_state jsonb not null default '{}'::jsonb,
  lamp_state jsonb not null default '{}'::jsonb,
  window_state jsonb not null default '{}'::jsonb,
  table_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.room_settings (
  room_code text primary key references public.rooms(code) on delete cascade,
  max_players int not null default 5 check (max_players between 2 and 5),
  is_locked boolean not null default false,
  allow_guest_tv_control boolean not null default true,
  allow_guest_screen_share boolean not null default true,
  allow_guest_radio boolean not null default true,
  allow_guest_atmosphere boolean not null default true,
  allow_voice_chat boolean not null default true
);

create table if not exists public.room_members (
  room_code text references public.rooms(code) on delete cascade,
  user_id text references public.users(id) on delete cascade,
  nickname text not null,
  joined_at timestamptz not null default now(),
  primary key (room_code, user_id)
);

create table if not exists public.room_activities (
  id uuid primary key default gen_random_uuid(),
  room_code text references public.rooms(code) on delete cascade,
  actor_id text not null,
  actor_name text not null,
  action text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.shared_media (
  id uuid primary key default gen_random_uuid(),
  room_code text references public.rooms(code) on delete cascade,
  uploader_id text not null,
  uploader_name text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes int not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);
