# Campus Radar Intelligence Desk

## Foundation scope

This phase adds private, server-side intelligence records without changing the public publishing contract.

### Data model

- `intelligence_sources`: configurable RSS, website, search, news, social, newsletter, submission and API sources.
- `intelligence_items`: normalized discovery candidates across five editorial desks, with separate source trust, extraction confidence, editorial relevance and verification fields.
- `intelligence_evidence`: source pages and supporting evidence retained independently from AI-generated summaries.
- `intelligence_runs`: operational history and batch-level metrics.
- `intelligence_reviews`: append-only editorial decisions and corrections.

Existing `opportunities`, `radar_items` and `stories` remain the publishing destinations. Discovery records do not become public content merely because they have been found or scored.

### Editorial desks

- `CAMPUS_PULSE`: FUNAAB-specific developments.
- `NIGERIA_WATCH`: national education, policy and youth developments.
- `OPPORTUNITIES_RADAR`: scholarships, internships, grants, competitions, fellowships and related calls.
- `GLOBAL_WATCH`: international opportunities accessible to Nigerian students.
- `STORY_OPPORTUNITIES`: tips, emerging issues and potential public-interest stories.

### Safety and integrity

- All new tables have RLS enabled and no anon/authenticated grants. Access is through trusted server-side code using the service role.
- Source trust, extraction confidence and editorial relevance are independent fields.
- Deadline state explicitly distinguishes confirmed, unverified and unspecified values.
- Original URLs and retrieval timestamps are retained as evidence.
- `dedupe_key` is unique to prevent duplicate ingestion at the database boundary.
- AI output is stored as structured data, not treated as evidence by itself.
- Publishing references are recorded as a target type and UUID; public records remain in the existing tables.

### Expiry retention

The previous hourly cron job permanently deleted expired opportunities. This migration removes that destructive job and replaces it with an hourly update to `opportunities.expired_at`. It does not change existing publication status values or delete records. Application code can later use this field to display expiry without losing the historical record.

### Not included in this phase

No source crawling, search provider, scheduled Worker, AI extraction, email notification, admin UI, or automatic publishing is enabled by this migration. Those will be introduced in subsequent reviewable changes after the schema is deployed and verified.
