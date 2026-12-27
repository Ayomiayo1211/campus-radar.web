import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/server/auth';
import { getSupabaseAdmin, toCamelCase } from '@/lib/server/supabase';

const MANAGERS = ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'] as const;
const DESKS = ['CAMPUS_PULSE', 'NIGERIA_WATCH', 'OPPORTUNITIES_RADAR', 'GLOBAL_WATCH', 'STORY_OPPORTUNITIES'] as const;
const SOURCE_TYPES = ['RSS', 'WEBSITE', 'SEARCH', 'NEWS', 'SOCIAL', 'NEWSLETTER', 'SUBMISSION', 'API'] as const;

const sourceFields = {
  name: z.string().trim().min(2).max(120),
  sourceType: z.enum(SOURCE_TYPES),
  desk: z.array(z.enum(DESKS)).min(1).max(5),
  url: z.string().trim().url().max(2048),
  organisation: z.string().trim().max(120).nullable().optional(),
  trustScore: z.number().int().min(0).max(100),
  enabled: z.boolean(),
  pollIntervalMinutes: z.number().int().min(15).max(10080),
};

const createSchema = z.object(sourceFields).strict();
const updateSchema = z.object({
  name: sourceFields.name.optional(),
  sourceType: sourceFields.sourceType.optional(),
  desk: sourceFields.desk.optional(),
  url: sourceFields.url.optional(),
  organisation: sourceFields.organisation,
  trustScore: sourceFields.trustScore.optional(),
  enabled: sourceFields.enabled.optional(),
  pollIntervalMinutes: sourceFields.pollIntervalMinutes.optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required');

function normalizeUrl(value: string) {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only HTTP and HTTPS source URLs are allowed');
  parsed.hash = '';
  if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  return parsed.toString();
}

function authError(error: unknown) {
  const forbidden = error instanceof Error && error.message === 'Forbidden';
  return NextResponse.json(
    { error: forbidden ? 'You do not have permission to manage intelligence sources' : 'Authentication required' },
    { status: forbidden ? 403 : 401 },
  );
}

export async function GET() {
  try { await requireRole([...MANAGERS]); } catch (error) { return authError(error); }
  const db = getSupabaseAdmin() as any;
  const { data, error } = await db.from('intelligence_sources').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) return NextResponse.json({ error: 'Could not load intelligence sources' }, { status: 500 });
  return NextResponse.json({ data: toCamelCase(data ?? []) });
}

export async function POST(request: NextRequest) {
  let actor;
  try { actor = await requireRole([...MANAGERS]); } catch (error) { return authError(error); }
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid source details', details: parsed.error.flatten() }, { status: 400 });

  let canonicalUrl: string;
  try { canonicalUrl = normalizeUrl(parsed.data.url); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid source URL' }, { status: 400 }); }

  const db = getSupabaseAdmin() as any;
  const { data, error } = await db.from('intelligence_sources').insert({
    name: parsed.data.name,
    source_type: parsed.data.sourceType,
    desk: parsed.data.desk,
    url: parsed.data.url,
    canonical_url: canonicalUrl,
    organisation: parsed.data.organisation || null,
    trust_score: parsed.data.trustScore,
    enabled: parsed.data.enabled,
    poll_interval_minutes: parsed.data.pollIntervalMinutes,
    created_by: actor.id,
  }).select('*').single();

  if (error?.code === '23505') return NextResponse.json({ error: 'A source with this canonical URL already exists' }, { status: 409 });
  if (error) return NextResponse.json({ error: 'Could not create intelligence source' }, { status: 500 });
  return NextResponse.json({ data: toCamelCase(data) }, { status: 201 });
}
