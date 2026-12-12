-- Roark AI Revenue Recovery & Operations Schema (PostgreSQL / Supabase)
-- Run this SQL in your Supabase SQL Editor to provision all production tables.

create table if not exists public.leads (
  id text primary key,
  name text not null,
  phone text not null,
  email text not null,
  address text not null,
  city text not null,
  job_value integer not null default 0,
  roark_score integer not null default 50,
  stage text not null,
  source text not null,
  roof_summary text not null,
  insurance_carrier text not null default '',
  speed_to_lead_seconds integer not null default 12,
  assigned_rep text not null,
  avatar_color text not null default '#3B82F6',
  last_touch text not null default 'Just now',
  created_at timestamptz not null default now()
);

create table if not exists public.clients (
  id text primary key,
  name text not null,
  property_address text not null,
  city text not null,
  phone text not null,
  email text not null,
  roof_type text not null,
  roof_age_years integer not null default 10,
  square_footage integer not null default 2400,
  lifetime_value integer not null default 0,
  claim_status text not null,
  carrier text not null,
  last_service_date date not null
);

create table if not exists public.bookings (
  id text primary key,
  lead_id text references public.leads(id) on delete set null,
  homeowner_name text not null,
  address text not null,
  city text not null,
  date date not null,
  time_slot text not null,
  inspector_name text not null,
  inspection_type text not null,
  estimated_value integer not null default 0,
  status text not null,
  notes text not null default ''
);

create table if not exists public.revenue_ledger (
  id text primary key,
  lead_id text references public.leads(id) on delete set null,
  lead_name text not null,
  city text not null,
  original_status text not null,
  ai_call_date date not null,
  booked_date date not null,
  job_value integer not null,
  roark_fee integer not null,
  status text not null,
  lead_source text not null,
  roof_notes text not null default '',
  is_featured_roi boolean not null default false
);

create table if not exists public.unibox_threads (
  id text primary key,
  lead_name text not null,
  address text not null,
  city text not null,
  stage text not null,
  roark_score integer not null,
  job_value integer not null,
  channel text not null,
  unread boolean not null default false,
  ai_summary text not null,
  updated_at text not null,
  messages jsonb not null default '[]'::jsonb
);

create table if not exists public.activity_events (
  id text primary key,
  message text not null,
  city text not null,
  category text not null,
  timestamp_label text not null,
  created_at timestamptz not null default now(),
  value_delta integer
);

create table if not exists public.daily_metrics (
  date date primary key,
  day text not null,
  current_month integer not null default 0,
  last_month integer not null default 0,
  leads_handled integer not null default 0,
  inspections_booked integer not null default 0
);

create table if not exists public.team_members (
  id text primary key,
  name text not null,
  email text not null,
  role text not null,
  territory text not null,
  active_jobs integer not null default 0,
  close_rate numeric(5,2) not null default 0,
  status text not null default 'Active'
);

create table if not exists public.integrations (
  id text primary key,
  name text not null,
  category text not null,
  description text not null,
  connected boolean not null default false,
  last_sync text not null,
  synced_records integer not null default 0,
  webhook_url text not null default ''
);

create table if not exists public.workspace_settings (
  id text primary key default 'default',
  profile jsonb not null,
  billing jsonb not null,
  updated_at timestamptz not null default now()
);
