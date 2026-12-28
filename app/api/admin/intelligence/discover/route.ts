import { NextResponse } from 'next/server';
import Parser from 'rss-parser';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { requireRole } from '@/lib/server/auth';
import { getSupabaseAdmin } from '@/lib/server/supabase';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MANAGERS = ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'] as const;
const DESKS = new Set(['CAMPUS_PULSE', 'NIGERIA_WATCH', 'OPPORTUNITIES_RADAR', 'GLOBAL_WATCH', 'STORY_OPPORTUNITIES']);
const parser = new Parser({ timeout: 10000 });

type Source = { id: string; name: string; source_type: string; desk: string[]; url: string; organisation: string | null; trust_score: number; poll_interval_minutes: number; last_checked_at: string | null };
type FeedItem = Record<string, unknown> & { title?: string; link?: string; isoDate?: string; pubDate?: string };

function safePublicFeedUrl(raw: string): URL {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Only HTTP(S) feeds are supported');
  if (url.username || url.password) throw new Error('Feed URLs must not contain credentials');
  if (url.port && !((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80'))) throw new Error('Non-standard feed ports are not allowed');
  if (!host || isIP(host) !== 0) throw new Error('IP-literal feed hosts are not allowed');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host === 'metadata.google.internal') throw new Error('Private or local feed hosts are not allowed');
  return url;
}
function canonicalize(raw: string): string {
  const url = new URL(raw); url.hash = '';
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString();
}
async function fetchFeed(rawUrl: string): Promise<string> {
  let current = safePublicFeedUrl(rawUrl);
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetch(current.toString(), { redirect: 'manual', headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9', 'User-Agent': 'CampusRadarIntelligence/1.0 (+https://campusradarfunaab.com.ng)' }, signal: AbortSignal.timeout(12000) });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirects === 3) throw new Error('Feed redirect limit exceeded');
      current = safePublicFeedUrl(new URL(location, current).toString()); continue;
    }
    if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
    const type = response.headers.get('content-type') ?? '';
    if (type && !/(xml|rss|atom|text\/plain)/i.test(type)) throw new Error('Source did not return an XML feed');
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > 1_000_000) throw new Error('Feed exceeds the 1 MB size limit');
    if (!response.body) throw new Error('Feed response was empty');
    // Enforce the limit while streaming: Content-Length can be absent or inaccurate,
    // and response.text() would buffer an unbounded body before checking its size.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let body = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > 1_000_000) {
          await reader.cancel();
          throw new Error('Feed exceeds the 1 MB size limit');
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    return body;
  }
  throw new Error('Could not fetch feed');
}
function cleanText(value: unknown, max = 12000): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, max) : null;
}
function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function safeError(error: unknown): string { return (error instanceof Error ? error.message : 'Source fetch failed').slice(0, 500); }

export async function POST() {
  try { await requireRole([...MANAGERS]); }
  catch (error) {
    const forbidden = error instanceof Error && error.message === 'Forbidden';
    return NextResponse.json({ error: forbidden ? 'You do not have permission to run discovery' : 'Authentication required' }, { status: forbidden ? 403 : 401 });
  }
  const db = getSupabaseAdmin() as any;
  const startedAt = new Date();
  const { data: run, error: runError } = await db.from('intelligence_runs').insert({ trigger_type: 'MANUAL', status: 'RUNNING' }).select('id').single();
  if (runError || !run) return NextResponse.json({ error: 'Could not start discovery run' }, { status: 500 });
  const { data: allSources, error: sourceError } = await db.from('intelligence_sources').select('id,name,source_type,desk,url,organisation,trust_score,poll_interval_minutes,last_checked_at').eq('enabled', true).eq('source_type', 'RSS').order('last_checked_at', { ascending: true, nullsFirst: true }).limit(20);
  if (sourceError) {
    await db.from('intelligence_runs').update({ status: 'FAILED', finished_at: new Date().toISOString(), error_count: 1, error_details: [{ error: 'Could not load RSS sources' }] }).eq('id', run.id);
    return NextResponse.json({ error: 'Could not load registered RSS sources' }, { status: 500 });
  }
  const dueSources = ((allSources ?? []) as Source[]).filter(source => !source.last_checked_at || startedAt.getTime() - new Date(source.last_checked_at).getTime() >= source.poll_interval_minutes * 60000).slice(0, 10);
  let pagesFetched = 0, itemsDiscovered = 0, itemsNew = 0, errorCount = 0;
  const errors: Array<{ sourceId: string; source: string; error: string }> = [];
  for (const source of dueSources) {
    try {
      const feed = await parser.parseString(await fetchFeed(source.url));
      pagesFetched++;
      for (const raw of (feed.items ?? []).slice(0, 30) as FeedItem[]) {
        const title = cleanText(raw.title, 500), link = typeof raw.link === 'string' ? raw.link.trim() : '';
        if (!title || !link) continue;
        let canonicalUrl: string;
        try { const itemUrl = new URL(link); if (!['http:','https:'].includes(itemUrl.protocol) || itemUrl.username || itemUrl.password) continue; canonicalUrl = canonicalize(itemUrl.toString()); } catch { continue; }
        itemsDiscovered++;
        const desk = (source.desk ?? []).find(value => DESKS.has(value)) ?? 'OPPORTUNITIES_RADAR';
        const summary = cleanText(raw.contentSnippet ?? raw.content ?? raw['content:encoded'], 4000);
        const publishedAt = validDate(raw.isoDate ?? raw.pubDate);
        const dedupeKey = createHash('sha256').update(canonicalUrl.toLowerCase()).digest('hex');
        const { data: inserted, error: insertError } = await db.from('intelligence_items').upsert({
          title, summary, item_type: desk === 'OPPORTUNITIES_RADAR' ? 'OPPORTUNITY' : desk === 'CAMPUS_PULSE' ? 'CAMPUS_NEWS' : desk === 'NIGERIA_WATCH' ? 'NATIONAL_NEWS' : desk === 'GLOBAL_WATCH' ? 'GLOBAL_NEWS' : 'STORY_LEAD',
          desk, organisation: source.organisation, primary_source_url: link, canonical_url: canonicalUrl, dedupe_key: dedupeKey, source_id: source.id,
          source_trust_score: source.trust_score, status: 'DISCOVERED', verification_status: 'UNVERIFIED',
        }, { onConflict: 'dedupe_key', ignoreDuplicates: true }).select('id').maybeSingle();
        if (insertError) throw new Error('Could not save a discovered item');
        let itemId = inserted?.id as string | undefined;
        if (!itemId) {
          const { data: existing, error: lookupError } = await db.from('intelligence_items').select('id').eq('dedupe_key', dedupeKey).maybeSingle();
          if (lookupError || !existing) throw new Error('Could not resolve duplicate discovery');
          itemId = existing.id;
          await db.from('intelligence_items').update({ last_seen_at: new Date().toISOString() }).eq('id', itemId);
        } else itemsNew++;
        const { error: evidenceError } = await db.from('intelligence_evidence').upsert({
          item_id: itemId, source_id: source.id, evidence_type: 'SOURCE_PAGE', url: link, canonical_url: canonicalUrl,
          title, excerpt: summary?.slice(0, 1200) ?? null, published_at: publishedAt, is_primary: true,
          metadata: { feedTitle: cleanText(feed.title, 200), feedUrl: source.url },
        }, { onConflict: 'item_id,canonical_url', ignoreDuplicates: true });
        if (evidenceError) throw new Error('Could not save source evidence');
      }
      const now = new Date().toISOString();
      await db.from('intelligence_sources').update({ last_checked_at: now, last_success_at: now, last_error: null, updated_at: now }).eq('id', source.id);
    } catch (error) {
      errorCount++;
      const message = safeError(error); errors.push({ sourceId: source.id, source: source.name, error: message });
      await db.from('intelligence_sources').update({ last_checked_at: new Date().toISOString(), last_error: message, updated_at: new Date().toISOString() }).eq('id', source.id);
    }
  }
  const status = errorCount === 0 ? 'SUCCEEDED' : pagesFetched > 0 ? 'PARTIAL' : 'FAILED';
  await db.from('intelligence_runs').update({
    status, finished_at: new Date().toISOString(), sources_checked: dueSources.length, pages_fetched: pagesFetched,
    items_discovered: itemsDiscovered, items_new: itemsNew, error_count: errorCount,
    summary: { skippedNotDue: (allSources?.length ?? 0) - dueSources.length, rssOnly: true }, error_details: errors,
  }).eq('id', run.id);
  return NextResponse.json({ runId: run.id, status, sourcesChecked: dueSources.length, pagesFetched, itemsDiscovered, itemsNew, errorCount, errors, message: 'RSS discoveries are stored privately for later AI processing and editorial review. Nothing was published.' });
}
