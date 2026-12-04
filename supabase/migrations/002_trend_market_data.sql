-- MerchFlow Studio — live Etsy market data on trend ideas.
-- Run once in the Supabase SQL Editor. Safe to run again.
alter table public.trend_ideas add column if not exists market jsonb;
