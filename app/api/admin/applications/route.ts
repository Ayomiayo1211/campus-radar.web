import { NextRequest, NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { getSupabaseAdmin } from '@/lib/server/supabase';
import { requireRole } from '@/lib/server/auth';
import { sendEmail } from '@/lib/server/email';

export const runtime = 'nodejs';

const REVIEW_ROLES = ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'] as const;
const STATUSES = ['NEW', 'REVIEWING', 'ACCEPTED', 'REJECTED'] as const;
const TEAM_LABELS: Record<string, string> = {
  EDITORIAL: 'Editorial', CREATIVE: 'Creative', PHOTOGRAPHY: 'Photography',
  PODCAST: 'Podcast', EVENTS: 'Events', PARTNERSHIPS: 'Partnerships',
};

function authError(error: unknown) {
  if (error instanceof Error && error.message === 'Forbidden') {
    return NextResponse.json({ error: 'You do not have permission to manage member applications.' }, { status: 403 });
  }
  return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

async function sendAcceptanceEmail(applicationId: string) {
  const db = getSupabaseAdmin() as any;
  const { data: application, error: loadError } = await db
    .from('member_applications')
    .select('id,full_name,email,teams,status,acceptance_email_status')
    .eq('id', applicationId)
    .maybeSingle();

  if (loadError) throw loadError;
  if (!application) throw new Error('Application not found.');
  if (application.status !== 'ACCEPTED') throw new Error('Only accepted applicants can receive an acceptance email.');

  // This conditional update is the send lock. Concurrent requests cannot claim the same email.
  const { data: claimed, error: claimError } = await db
    .from('member_applications')
    .update({ acceptance_email_status: 'SENDING', acceptance_email_error: null, updated_at: new Date().toISOString() })
    .eq('id', applicationId)
    .eq('status', 'ACCEPTED')
    .in('acceptance_email_status', ['NOT_SENT', 'FAILED'])
    .select('id')
    .maybeSingle();

  if (claimError) throw claimError;
  if (!claimed) {
    const { data: current } = await db.from('member_applications')
      .select('acceptance_email_status,acceptance_email_sent_at')
      .eq('id', applicationId).maybeSingle();
    return {
      status: current?.acceptance_email_status ?? 'NOT_SENT',
      sentAt: current?.acceptance_email_sent_at ?? null,
      alreadyHandled: true,
    };
  }

  const safeName = escapeHtml(application.full_name || 'Applicant');
  const teams = (Array.isArray(application.teams) ? application.teams : [])
    .map((team: string) => TEAM_LABELS[team] ?? team);
  const teamText = teams.length ? teams.join(', ') : 'Campus Radar';
  const teamHtml = teams.length
    ? teams.map((team: string) => '<li style="margin:0 0 6px">' + escapeHtml(team) + '</li>').join('')
    : '<li>Campus Radar</li>';
  const siteUrl = 'https://www.campusradarfunaab.com.ng';
  const html = `
    <div style="margin:0;padding:32px 16px;background:#f7f9fc;font-family:Arial,sans-serif;color:#101828">
      <div style="max-width:600px;margin:0 auto;overflow:hidden;border:1px solid #dce4f0;border-radius:14px;background:#ffffff">
        <div style="height:6px;background:linear-gradient(90deg,#173b87 0%,#2457c5 72%,#e63946 100%)"></div>
        <div style="padding:30px">
          <p style="margin:0 0 8px;color:#173b87;font-size:11px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase">Campus Radar · Recruitment</p>
          <h1 style="margin:0 0 14px;color:#173b87;font-size:25px">Your application has been accepted</h1>
          <p style="font-size:15px;line-height:1.7">Hello ${safeName},</p>
          <p style="font-size:15px;line-height:1.7">We are pleased to let you know that your application to join Campus Radar has been accepted. We appreciate your interest in contributing to our newsroom and campus community.</p>
          <div style="margin:22px 0;padding:18px;border:1px solid #dce4f0;border-radius:10px;background:#f8faff">
            <p style="margin:0 0 10px;color:#667085;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">Team placement</p>
            <ul style="margin:0;padding-left:20px;color:#173b87;font-size:14px;font-weight:bold;line-height:1.6">${teamHtml}</ul>
          </div>
          <p style="font-size:14px;line-height:1.7">The Campus Radar team will contact you with onboarding information and the next steps using this email address. Please keep an eye on your inbox.</p>
          <p style="margin-top:24px"><a href="${siteUrl}" style="display:inline-block;padding:12px 18px;border-radius:7px;background:#173b87;color:#ffffff;font-size:13px;font-weight:bold;text-decoration:none">Visit Campus Radar</a></p>
          <p style="margin-top:26px;color:#667085;font-size:13px;line-height:1.6">Welcome to the team,<br/><strong>Campus Radar</strong></p>
          <p style="margin:24px 0 0;color:#98a2b3;font-size:11px">This is an official recruitment update from Campus Radar.</p>
        </div>
      </div>
    </div>`;

  try {
    const env = getCloudflareContext().env as unknown as Record<string, unknown>;
    await sendEmail({
      to: application.email,
      subject: 'Your Campus Radar application has been accepted',
      html,
      env,
    });
    const sentAt = new Date().toISOString();
    const { error: updateError } = await db.from('member_applications').update({
      acceptance_email_status: 'SENT',
      acceptance_email_sent_at: sentAt,
      acceptance_email_error: null,
      updated_at: sentAt,
    }).eq('id', applicationId);
    if (updateError) throw updateError;
    return { status: 'SENT', sentAt, alreadyHandled: false };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Email delivery failed.';
    await db.from('member_applications').update({
      acceptance_email_status: 'FAILED',
      acceptance_email_error: detail.slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq('id', applicationId);
    console.error('[admin applications] Acceptance email failed:', detail);
    return { status: 'FAILED', sentAt: null, alreadyHandled: false, error: 'The status was saved, but the acceptance email could not be sent. You can retry it.' };
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireRole([...REVIEW_ROLES]);
  } catch (error) {
    return authError(error);
  }

  const status = request.nextUrl.searchParams.get('status');
  const db = getSupabaseAdmin() as any;
  let query = db.from('member_applications').select('*').order('created_at', { ascending: false }).limit(300);
  if (status && STATUSES.includes(status as typeof STATUSES[number])) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) {
    console.error('[admin applications] Load failed:', error.message);
    return NextResponse.json({ error: 'Could not load applications.' }, { status: 500 });
  }
  return NextResponse.json({ applications: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(request: NextRequest) {
  let actor;
  try {
    actor = await requireRole([...REVIEW_ROLES]);
  } catch (error) {
    return authError(error);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const input = body as { id?: unknown; status?: unknown; action?: unknown };
  if (typeof input.id !== 'string' || !input.id) {
    return NextResponse.json({ error: 'Provide a valid application.' }, { status: 400 });
  }

  if (input.action === 'retry_acceptance_email') {
    const result = await sendAcceptanceEmail(input.id);
    return NextResponse.json({ acceptanceEmail: result }, { status: result.status === 'FAILED' ? 502 : 200 });
  }

  if (typeof input.status !== 'string' || !STATUSES.includes(input.status as typeof STATUSES[number])) {
    return NextResponse.json({ error: 'Provide a valid application status.' }, { status: 400 });
  }

  const db = getSupabaseAdmin() as any;
  const { data, error } = await db.from('member_applications').update({
    status: input.status,
    reviewed_by: actor.id,
    reviewed_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', input.id).select('id,status,reviewed_at').maybeSingle();

  if (error) {
    console.error('[admin applications] Update failed:', error.message);
    return NextResponse.json({ error: 'Could not update this application.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Application not found.' }, { status: 404 });

  if (input.status === 'ACCEPTED') {
    const acceptanceEmail = await sendAcceptanceEmail(input.id);
    return NextResponse.json({
      application: { ...data, acceptance_email_status: acceptanceEmail.status, acceptance_email_sent_at: acceptanceEmail.sentAt },
      acceptanceEmail,
    });
  }

  return NextResponse.json({ application: { ...data, acceptance_email_status: 'NOT_SENT', acceptance_email_sent_at: null } });
}
