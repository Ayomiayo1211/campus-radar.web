-- Campus Radar Intelligence Desk: discovery and editorial foundation.
-- All intelligence records are private server-side data. Public publishing continues
-- through the existing opportunities, radar_items and stories tables.

create table if not exists public.intelligence_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_type text not null check (source_type in (
    'RSS', 'WEBSITE', 'SEARCH', 'NEWS', 'SOCIAL', 'NEWSLETTER', 'SUBMISSION', 'API'
  )),
  desk text[] not null default array['OPPORTUNITIES']::text[],
  url text not null,
  canonical_url text not null,
  organisation text,
  trust_score smallint not null default 50 check (trust_score between 0 and 100),
  enabled boolean not null default true,
  poll_interval_minutes integer not null default 180 check (poll_interval_minutes between 15 and 10080),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  configuration jsonb not null default '{}'::jsonb,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intelligence_sources_canonical_url_key unique (canonical_url)
);

create table if not exists public.intelligence_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text,
  item_type text not null check (item_type in ('OPPORTUNITY', 'CAMPUS_NEWS', 'NATIONAL_NEWS', 'GLOBAL_NEWS', 'STORY_LEAD', 'EVENT', 'OTHER')),
  desk text not null check (desk in ('CAMPUS_PULSE', 'NIGERIA_WATCH', 'OPPORTUNITIES_RADAR', 'GLOBAL_WATCH', 'STORY_OPPORTUNITIES')),
  category text,
  organisation text,
  location text,
  eligibility text,
  funding text,
  deadline timestamptz,
  deadline_status text not null default 'UNSPECIFIED' check (deadline_status in ('CONFIRMED', 'UNVERIFIED', 'UNSPECIFIED')),
  application_url text,
  primary_source_url text not null,
  canonical_url text not null,
  dedupe_key text not null,
  source_id uuid references public.intelligence_sources(id) on delete set null,
  status text not null default 'DISCOVERED' check (status in (
    'DISCOVERED', 'PROCESSING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED',
    'PUBLISHED', 'EXPIRED', 'WITHDRAWN', 'DUPLICATE', 'BLOCKED', 'FAILED'
  )),
  source_trust_score smallint check (source_trust_score between 0 and 100),
  extraction_confidence smallint check (extraction_confidence between 0 and 100),
  editorial_relevance_score smallint check (editorial_relevance_score between 0 and 100),
  verification_status text not null default 'UNVERIFIED' check (verification_status in ('UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED', 'CONFLICTING', 'SUSPICIOUS')),
  verification_notes text,
  ai_payload jsonb not null default '{}'::jsonb,
  published_target_type text check (published_target_type in ('OPPORTUNITY', 'RADAR_ITEM', 'STORY')),
  published_target_id uuid,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intelligence_items_dedupe_key_key unique (dedupe_key)
);

create table if not exists public.intelligence_evidence (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.intelligence_items(id) on delete cascade,
  source_id uuid references public.intelligence_sources(id) on delete set null,
  evidence_type text not null default 'SOURCE_PAGE' check (evidence_type in (
    'SOURCE_PAGE', 'OFFICIAL_ANNOUNCEMENT', 'APPLICATION_PAGE', 'NEWS_REPORT',
    'SOCIAL_POST', 'DOCUMENT', 'EDITOR_NOTE'
  )),
  url text not null,
  canonical_url text not null,
  title text,
  excerpt text,
  content_hash text,
  published_at timestamptz,
  retrieved_at timestamptz not null default now(),
  is_primary boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint intelligence_evidence_item_url_key unique (item_id, canonical_url)
);

create table if not exists public.intelligence_runs (
  id uuid primary key default gen_random_uuid(),
  desk text check (desk is null or desk in ('CAMPUS_PULSE', 'NIGERIA_WATCH', 'OPPORTUNITIES_RADAR', 'GLOBAL_WATCH', 'STORY_OPPORTUNITIES')),
  trigger_type text not null default 'SCHEDULED' check (trigger_type in ('SCHEDULED', 'MANUAL', 'RETRY')),
  status text not null default 'RUNNING' check (status in ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'CANCELLED')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources_checked integer not null default 0 check (sources_checked >= 0),
  pages_fetched integer not null default 0 check (pages_fetched >= 0),
  items_discovered integer not null default 0 check (items_discovered >= 0),
  items_new integer not null default 0 check (items_new >= 0),
  items_reviewed integer not null default 0 check (items_reviewed >= 0),
  error_count integer not null default 0 check (error_count >= 0),
  summary jsonb not null default '{}'::jsonb,
  error_details jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.intelligence_reviews (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.intelligence_items(id) on delete cascade,
  reviewer_id uuid references public.users(id) on delete set null,
  decision text not null check (decision in ('APPROVE', 'REJECT', 'REQUEST_CHANGES', 'MARK_DUPLICATE', 'MARK_WITHDRAWN')),
  notes text,
  correction_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists intelligence_sources_enabled_type_idx
  on public.intelligence_sources (enabled, source_type);
create index if not exists intelligence_sources_next_check_idx
  on public.intelligence_sources (enabled, last_checked_at);
create index if not exists intelligence_items_status_created_idx
  on public.intelligence_items (status, created_at desc);
create index if not exists intelligence_items_desk_status_idx
  on public.intelligence_items (desk, status, created_at desc);
create index if not exists intelligence_items_deadline_idx
  on public.intelligence_items (deadline)
  where deadline is not null;
create index if not exists intelligence_items_source_id_idx
  on public.intelligence_items (source_id);
create index if not exists intelligence_evidence_item_retrieved_idx
  on public.intelligence_evidence (item_id, retrieved_at desc);
create index if not exists intelligence_runs_started_idx
  on public.intelligence_runs (started_at desc);
create index if not exists intelligence_reviews_item_created_idx
  on public.intelligence_reviews (item_id, created_at desc);

alter table public.intelligence_sources enable row level security;
alter table public.intelligence_items enable row level security;
alter table public.intelligence_evidence enable row level security;
alter table public.intelligence_runs enable row level security;
alter table public.intelligence_reviews enable row level security;

revoke all on public.intelligence_sources, public.intelligence_items,
  public.intelligence_evidence, public.intelligence_runs,
  public.intelligence_reviews from anon, authenticated;

grant all on public.intelligence_sources, public.intelligence_items,
  public.intelligence_evidence, public.intelligence_runs,
  public.intelligence_reviews to service_role;

-- Preserve expired opportunity history instead of permanently deleting it.
-- The existing public status lifecycle remains unchanged; expired_at is additive.
alter table public.opportunities
  add column if not exists expired_at timestamptz;

create index if not exists opportunities_expired_at_idx
  on public.opportunities (expired_at)
  where expired_at is not null;

do $$
declare
  existing_job_id bigint;
begin
  if to_regclass('cron.job') is not null then
    select jobid into existing_job_id
    from cron.job
    where jobname = 'campus-radar-delete-expired-opportunities'
    limit 1;

    if existing_job_id is not null then
      perform cron.unschedule(existing_job_id);
    end if;

    if not exists (
      select 1 from cron.job
      where jobname = 'campus-radar-mark-expired-opportunities'
    ) then
      perform cron.schedule(
        'campus-radar-mark-expired-opportunities',
        '0 * * * *',
        $job$
          update public.opportunities
          set expired_at = now(), updated_at = now()
          where deadline is not null
            and deadline < now()
            and expired_at is null;
        $job$
      );
    end if;
  end if;
end
$$;
