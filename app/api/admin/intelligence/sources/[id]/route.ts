import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/server/auth';
import { getSupabaseAdmin, toCamelCase } from '@/lib/server/supabase';

const MANAGERS = ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'] as const;
const DESKS = ['CAMPUS_PULSE', 'NIGERIA_WATCH', 'OPPORTUNITIES_RADAR', 'GLOBAL_WATCH', 'STORY_OPPORTUNITIES'] as const;
const SOURCE_TYPES = ['RSS', 'WEBSITE', 'SEARCH', 'NEWS', 'SOCIAL', 'NEWSLETTER', 'SUBMISSION', 'API'] as const;
const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  sourceType: z.enum(SOURCE_TYPES).optional(),
  desk: z.array(z.enum(DESKS)).min(1).max(5).optional(),
  url: z.string().trim().url().max(2048).optional(),
  organisation: z.string().trim().max(120).nullable().optional(),
  trustScore: z.number().int().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
  pollIntervalMinutes: z.number().int().min(15).max(10080).optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required');

function authError(error: unknown) {
  const forbidden = error instanceof Error && error.message === 'Forbidden';
  return NextResponse.json({ error: forbidden ? 'You do not have permission to manage intelligence sources' : 'Authentication required' }, { status: forbidden ? 403 : 401 });
}
function normalizeUrl(value: string) {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only HTTP and HTTPS source URLs are allowed');
  parsed.hash = '';
  if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  return parsed.toString();
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try { await requireRole([...MANAGERS]); } catch (error) { return authError(error); }
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid source ID' }, { status: 400 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid source details', details: parsed.error.flatten() }, { status: 400 });

  const values = parsed.data;
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (values.name !== undefined) update.name = values.name;
  if (values.sourceType !== undefined) update.source_type = values.sourceType;
  if (values.desk !== undefined) update.desk = values.desk;
  if (values.url !== undefined) {
    try { update.canonical_url = normalizeUrl(values.url); }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid source URL' }, { status: 400 }); }
    update.url = values.url;
  }
  if (values.organisation !== undefined) update.organisation = values.organisation || null;
  if (values.trustScore !== undefined) update.trust_score = values.trustScore;
  if (values.enabled !== undefined) update.enabled = values.enabled;
  if (values.pollIntervalMinutes !== undefined) update.poll_interval_minutes = values.pollIntervalMinutes;

  const db = getSupabaseAdmin() as any;
  const { data, error } = await db.from('intelligence_sources').update(update).eq('id', id).select('*').maybeSingle();
  if (error?.code === '23505') return NextResponse.json({ error: 'A source with this canonical URL already exists' }, { status: 409 });
  if (error) return NextResponse.json({ error: 'Could not update intelligence source' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Source not found' }, { status: 404 });
  return NextResponse.json({ data: toCamelCase(data) });
}
