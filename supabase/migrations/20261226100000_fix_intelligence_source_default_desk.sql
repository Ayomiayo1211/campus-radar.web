-- Correct the default editorial desk for newly registered opportunity sources.
alter table public.intelligence_sources
  alter column desk set default array['OPPORTUNITIES_RADAR']::text[];
