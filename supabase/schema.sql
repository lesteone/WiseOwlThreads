-- ─────────────────────────────────────────────────────────────
-- MerchFlow Studio — Supabase schema
-- Run in the Supabase SQL editor (or `supabase db push`).
-- Column names are snake_case versions of the TypeScript fields in
-- src/lib/types.ts; the repository maps between them automatically.
-- Every table is protected by Row Level Security: users only see their rows.
-- ─────────────────────────────────────────────────────────────

-- Users: Supabase Auth owns auth.users; profiles holds app-level info.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Trend ideas (source: simulated | ai-generated | verified)
create table if not exists public.trend_ideas (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  audience text not null default '',
  niche text not null default '',
  concept text not null default '',
  suggested_artwork text not null default '',
  phrases jsonb not null default '[]',
  palette jsonb not null default '[]',
  style text not null,
  aesthetic text not null default '',
  season text not null default 'evergreen',
  keywords jsonb not null default '[]',
  opportunity_score int not null check (opportunity_score between 0 and 100),
  competition text not null check (competition in ('low','medium','high')),
  reasoning text not null default '',
  source text not null check (source in ('simulated','ai-generated','verified')),
  market jsonb,                                  -- live Etsy market snapshot (see migrations/002)
  saved boolean not null default false,
  created_at timestamptz not null default now()
);

-- Design projects (a brief that produces many artwork variations)
create table if not exists public.design_projects (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  trend_id text references public.trend_ideas (id) on delete set null,
  brief jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Generated artwork + saved designs. status 'draft' = generated, not yet kept;
-- any other status = in the saved design library.
create table if not exists public.designs (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id text not null references public.design_projects (id) on delete cascade,
  name text not null,
  prompt text not null,
  brief jsonb not null,
  image_url text not null,
  format text not null check (format in ('svg','png')),
  width int not null,
  height int not null,
  transparent boolean not null default true,
  provider text not null,
  status text not null check (status in ('draft','saved','approved','rejected','archived')),
  tags jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists designs_user_status_idx on public.designs (user_id, status);

-- Product listings
create table if not exists public.product_listings (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  design_id text not null references public.designs (id) on delete cascade,
  template_id text not null,
  etsy_title text not null,
  shopify_title text not null,
  description text not null,
  etsy_tags jsonb not null default '[]',
  seo_keywords jsonb not null default '[]',
  meta_description text not null default '',
  alt_text text not null default '',
  pricing jsonb not null default '[]',
  attributes jsonb not null default '{}',
  social_captions jsonb not null default '[]',
  provider text not null,
  status text not null check (status in ('draft','reviewed','ready')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Product launch workflows (one per design; steps array holds approvals)
create table if not exists public.launch_workflows (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  design_id text not null unique references public.designs (id) on delete cascade,
  listing_id text references public.product_listings (id) on delete set null,
  steps jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mockups
create table if not exists public.mockups (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  design_id text not null references public.designs (id) on delete cascade,
  product_type text not null,
  color_variant text not null,
  color_hex text not null,
  provider text not null default 'placeholder',
  created_at timestamptz not null default now()
);

-- Per-user preferences (brand, defaults, templates). Never secrets.
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- Integration credentials & configuration (for future per-user OAuth).
-- Secret material must live in Supabase Vault (vault.secrets); this table
-- stores only a reference to it plus non-secret config. Not used yet.
create table if not exists public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('openai','shopify','etsy','printify','printful','gelato')),
  config jsonb not null default '{}',          -- e.g. shop domain, shop id (non-secret)
  vault_secret_id uuid,                         -- reference into vault.secrets
  status text not null default 'disconnected' check (status in ('disconnected','connected','error')),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider)
);

-- ── Table privileges ─────────────────────────────────────────
-- Newer Supabase projects no longer grant table access to API roles
-- automatically. Only signed-in users get access (never anon); RLS below
-- then limits each user to their own rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles, public.trend_ideas, public.design_projects, public.designs,
  public.product_listings, public.launch_workflows, public.mockups,
  public.user_settings, public.integration_credentials
to authenticated;

-- ── Row Level Security ───────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['trend_ideas','design_projects','designs','product_listings','launch_workflows','mockups','user_settings','integration_credentials'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- ── Storage: artwork bucket ──────────────────────────────────
-- Public read so <img> tags work; objects live under "<user_id>/<file>" with
-- unguessable ids. Switch to a private bucket + signed URLs for stricter privacy.
insert into storage.buckets (id, name, public)
values ('artwork', 'artwork', true)
on conflict (id) do nothing;

drop policy if exists "artwork owner write" on storage.objects;
create policy "artwork owner write" on storage.objects for insert to authenticated
  with check (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "artwork owner read" on storage.objects;
create policy "artwork owner read" on storage.objects for select to authenticated
  using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "artwork owner update" on storage.objects;
create policy "artwork owner update" on storage.objects for update to authenticated
  using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "artwork owner delete" on storage.objects;
create policy "artwork owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
