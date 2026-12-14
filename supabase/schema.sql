-- Roark AI Revenue Recovery & Operations — Full Supabase Backbone Schema
-- Includes: Auth Operator Profiles, CRM & Operations Tables, pgvector Semantic Index,
-- pgmq Recovery Job Queue, pg_cron Scheduled Tasks, and Row Level Security.

-- 1. Core Extensions
create extension if not exists pgcrypto;
create extension if not exists vector;
create extension if not exists pg_cron;
create extension if not exists pgmq;
create extension if not exists pg_net;

-- 2. Operator Profiles (Linked to Supabase Auth — Email & Google OAuth)
create table if not exists public.operator_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text not null,
  company_name text not null default 'Apex Crest Roofing & Restoration',
  role_title text not null default 'VP of Operations',
  avatar_id text not null default 'zoia',
  auth_provider text not null default 'email',
  google_sub text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.operator_profiles (
    id,
    email,
    full_name,
    company_name,
    role_title,
    avatar_id,
    auth_provider,
    google_sub
  )
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, 'operator'), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'company_name', 'Apex Crest Roofing & Restoration'),
    coalesce(new.raw_user_meta_data ->> 'role_title', 'VP of Operations'),
    coalesce(new.raw_user_meta_data ->> 'avatar_id', 'zoia'),
    coalesce(new.raw_app_meta_data ->> 'provider', 'email'),
    new.raw_user_meta_data ->> 'sub'
  )
  on conflict (id) do update
  set
    email = excluded.email,
    full_name = coalesce(nullif(excluded.full_name, ''), public.operator_profiles.full_name),
    auth_provider = excluded.auth_provider,
    google_sub = coalesce(excluded.google_sub, public.operator_profiles.google_sub),
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 3. Core Roofing Operations & CRM Tables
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
  embedding vector(768),
  created_at timestamptz not null default now()
);

create index if not exists leads_stage_idx on public.leads (stage);
create index if not exists leads_embedding_hnsw_idx
  on public.leads using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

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

create index if not exists bookings_date_idx on public.bookings (date, status);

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

create table if not exists public.roof_documents (
  id text primary key,
  client_id text references public.clients(id) on delete set null,
  booking_id text references public.bookings(id) on delete set null,
  lead_id text references public.leads(id) on delete set null,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null default 0,
  category text not null default 'Inspection Photo',
  storage_bucket text not null default 'roof-documents',
  storage_path text not null,
  uploaded_by text not null default 'Operator',
  created_at timestamptz not null default now()
);

create index if not exists roof_documents_links_idx
  on public.roof_documents (client_id, booking_id, lead_id);

-- 4. pgvector Knowledge Index & Semantic Similarity Search
create table if not exists public.lead_knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads(id) on delete cascade,
  chunk_type text not null default 'roof_summary',
  content text not null,
  embedding vector(768) not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists lead_knowledge_chunks_hnsw_idx
  on public.lead_knowledge_chunks using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

create or replace function public.match_leads_semantic(
  query_embedding vector(768),
  match_threshold float default 0.35,
  match_count int default 8
)
returns table (
  lead_id text,
  name text,
  city text,
  stage text,
  job_value integer,
  roof_summary text,
  similarity float
)
language sql
stable
as $$
  select
    l.id as lead_id,
    l.name,
    l.city,
    l.stage,
    l.job_value,
    l.roof_summary,
    1 - (l.embedding <=> query_embedding) as similarity
  from public.leads l
  where l.embedding is not null
    and 1 - (l.embedding <=> query_embedding) >= match_threshold
  order by l.embedding <=> query_embedding asc
  limit greatest(match_count, 1);
$$;

-- 5. Job Queue (pgmq + Audit Table) & Cron Automation
select pgmq.create('roark_recovery_queue');

create table if not exists public.backend_jobs (
  id uuid primary key default gen_random_uuid(),
  queue_msg_id bigint,
  job_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued', -- queued | processing | completed | failed
  attempts integer not null default 0,
  scheduled_for timestamptz not null default now(),
  completed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists backend_jobs_status_idx
  on public.backend_jobs (status, scheduled_for);

create or replace function public.enqueue_recovery_job(
  p_job_type text,
  p_payload jsonb default '{}'::jsonb,
  p_delay_seconds integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pgmq
as $$
declare
  v_msg_id bigint;
  v_job_id uuid := gen_random_uuid();
begin
  select pgmq.send(
    'roark_recovery_queue',
    jsonb_build_object(
      'job_id', v_job_id,
      'job_type', p_job_type,
      'payload', coalesce(p_payload, '{}'::jsonb)
    ),
    greatest(coalesce(p_delay_seconds, 0), 0)
  ) into v_msg_id;

  insert into public.backend_jobs (
    id,
    queue_msg_id,
    job_type,
    payload,
    status,
    scheduled_for
  )
  values (
    v_job_id,
    v_msg_id,
    p_job_type,
    coalesce(p_payload, '{}'::jsonb),
    'queued',
    now() + make_interval(secs => greatest(coalesce(p_delay_seconds, 0), 0))
  );

  return v_job_id;
end;
$$;

create or replace function public.read_recovery_jobs(
  p_qty integer default 10,
  p_vt_seconds integer default 60
)
returns table (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamptz,
  vt timestamptz,
  message jsonb
)
language sql
security definer
set search_path = public, pgmq
as $$
  select msg_id, read_ct, enqueued_at, vt, message
  from pgmq.read('roark_recovery_queue', greatest(p_vt_seconds, 10), greatest(p_qty, 1));
$$;

create or replace function public.archive_recovery_job(
  p_msg_id bigint,
  p_job_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pgmq
as $$
declare
  v_archived boolean;
begin
  select pgmq.archive('roark_recovery_queue', p_msg_id) into v_archived;
  if p_job_id is not null then
    update public.backend_jobs
    set status = 'completed',
        completed_at = now()
    where id = p_job_id;
  end if;
  return coalesce(v_archived, false);
end;
$$;

create or replace function public.fail_recovery_job(
  p_msg_id bigint,
  p_job_id uuid default null,
  p_error text default 'Worker execution error'
)
returns boolean
language plpgsql
security definer
set search_path = public, pgmq
as $$
declare
  v_archived boolean := false;
  v_attempts integer := 1;
begin
  if p_job_id is not null then
    update public.backend_jobs
    set attempts = attempts + 1,
        last_error = left(coalesce(p_error, 'Unknown error'), 500),
        status = case when attempts + 1 >= 3 then 'failed' else 'queued' end
    where id = p_job_id
    returning attempts into v_attempts;
  end if;

  if v_attempts >= 3 then
    select pgmq.archive('roark_recovery_queue', p_msg_id) into v_archived;
  end if;

  return coalesce(v_archived, false);
end;
$$;

create or replace function public.dispatch_edge_cron_worker(
  p_function_name text default 'roark-queue-worker',
  p_body jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_supabase_url text;
  v_edge_secret text;
  v_request_id bigint := null;
begin
  -- Expects optional Vault secrets ('roark_supabase_url', 'roark_edge_secret') when invoking remotely from pg_cron
  if to_regclass('vault.decrypted_secrets') is not null then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = ''roark_supabase_url'' limit 1'
      into v_supabase_url;
    execute 'select decrypted_secret from vault.decrypted_secrets where name = ''roark_edge_secret'' limit 1'
      into v_edge_secret;
  end if;

  if coalesce(v_supabase_url, '') <> '' and coalesce(v_edge_secret, '') <> '' then
    select net.http_post(
      url := rtrim(v_supabase_url, '/') || '/functions/v1/' || p_function_name,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-roark-edge-secret', v_edge_secret
      ),
      body := coalesce(p_body, '{}'::jsonb)
    ) into v_request_id;
  end if;

  return v_request_id;
end;
$$;

-- Scheduled pg_cron jobs (idempotent reschedule)
do $$
declare
  v_job record;
begin
  for v_job in
    select jobid from cron.job
    where jobname in ('roark-stale-lead-sweep', 'roark-daily-metrics-rollup', 'roark-queue-worker-tick')
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$$;

select cron.schedule(
  'roark-stale-lead-sweep',
  '*/15 * * * *',
  $$
    select public.enqueue_recovery_job(
      'ai_followup_sweep',
      jsonb_build_object('lead_id', l.id, 'stage', l.stage, 'reason', 'stale_48h'),
      0
    )
    from public.leads l
    where l.stage in ('New', 'AI Outbound', 'Interested')
      and l.created_at < now() - interval '48 hours'
    limit 10;
  $$
);

select cron.schedule(
  'roark-daily-metrics-rollup',
  '0 2 * * *',
  $$
    insert into public.daily_metrics (date, day, current_month, last_month, leads_handled, inspections_booked)
    values (
      current_date,
      to_char(current_date, 'Mon DD'),
      coalesce((select sum(job_value) from public.revenue_ledger where booked_date = current_date), 0),
      0,
      coalesce((select count(*) from public.leads where created_at::date = current_date), 0),
      coalesce((select count(*) from public.bookings where date = current_date), 0)
    )
    on conflict (date) do update
    set current_month = excluded.current_month,
        leads_handled = excluded.leads_handled,
        inspections_booked = excluded.inspections_booked;
    select public.dispatch_edge_cron_worker('roark-cron-rollup', '{}'::jsonb);
  $$
);

select cron.schedule(
  'roark-queue-worker-tick',
  '* * * * *',
  $$
    select public.dispatch_edge_cron_worker('roark-queue-worker', '{"batchSize": 10}'::jsonb);
  $$
);

-- 6. Supabase Storage Bucket & Policies (Roof Photos, Aerial Reports, Estimates)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'roof-documents',
  'roof-documents',
  false,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']
)
on conflict (id) do update
set public = false,
    file_size_limit = 26214400,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];

drop policy if exists "Authenticated read roof documents" on storage.objects;
create policy "Authenticated read roof documents"
  on storage.objects for select
  using (bucket_id = 'roof-documents' and auth.role() in ('authenticated', 'service_role'));

drop policy if exists "Authenticated upload roof documents" on storage.objects;
create policy "Authenticated upload roof documents"
  on storage.objects for insert
  with check (bucket_id = 'roof-documents' and auth.role() in ('authenticated', 'service_role'));

drop policy if exists "Authenticated delete roof documents" on storage.objects;
create policy "Authenticated delete roof documents"
  on storage.objects for delete
  using (bucket_id = 'roof-documents' and auth.role() in ('authenticated', 'service_role'));

-- 7. Supabase Realtime Publication
do $$
declare
  t text;
begin
  foreach t in array array[
    'leads',
    'clients',
    'bookings',
    'revenue_ledger',
    'unibox_threads',
    'activity_events',
    'daily_metrics',
    'team_members',
    'integrations',
    'workspace_settings',
    'roof_documents',
    'backend_jobs'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;

-- 8. Row Level Security Policies
alter table public.operator_profiles enable row level security;
alter table public.leads enable row level security;
alter table public.clients enable row level security;
alter table public.bookings enable row level security;
alter table public.revenue_ledger enable row level security;
alter table public.unibox_threads enable row level security;
alter table public.activity_events enable row level security;
alter table public.daily_metrics enable row level security;
alter table public.team_members enable row level security;
alter table public.integrations enable row level security;
alter table public.workspace_settings enable row level security;
alter table public.roof_documents enable row level security;
alter table public.lead_knowledge_chunks enable row level security;
alter table public.backend_jobs enable row level security;

drop policy if exists "Operators can view own profile" on public.operator_profiles;
create policy "Operators can view own profile"
  on public.operator_profiles for select
  using (auth.uid() = id);

drop policy if exists "Operators can update own profile" on public.operator_profiles;
create policy "Operators can update own profile"
  on public.operator_profiles for update
  using (auth.uid() = id);

do $$
declare
  t text;
begin
  foreach t in array array[
    'leads',
    'clients',
    'bookings',
    'revenue_ledger',
    'unibox_threads',
    'activity_events',
    'daily_metrics',
    'team_members',
    'integrations',
    'workspace_settings',
    'roof_documents',
    'lead_knowledge_chunks',
    'backend_jobs'
  ]
  loop
    execute format('drop policy if exists "Authenticated workspace access" on public.%I', t);
    execute format(
      'create policy "Authenticated workspace access" on public.%I for all using (auth.role() in (''authenticated'', ''service_role'')) with check (auth.role() in (''authenticated'', ''service_role''))',
      t
    );
  end loop;
end;
$$;
