import { getCloudflareContext } from '@opennextjs/cloudflare';
import { getSupabaseAdmin } from '@/lib/server/supabase';
import { sendEmail } from '@/lib/server/email';

type AttentionItem = { id: string; title: string; url: string; reason: string };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

export async function notifyEditorsOfIntelligenceReview(items: AttentionItem[]): Promise<{ attempted: boolean; sent: number; failed: number }> {
  if (!items.length) return { attempted: false, sent: 0, failed: 0 };
  try {
    const db = getSupabaseAdmin();
    const { data: editors, error } = await db.from('users')
      .select('email').in('role', ['EDITOR', 'SENIOR_EDITOR', 'SUPER_ADMIN']).eq('is_active', true);
    if (error) throw new Error('Could not load editorial notification recipients');
    const recipients = [...new Set((editors ?? []).map(({ email }) => email).filter((email): email is string => typeof email === 'string' && !!email.trim()))];
    if (!recipients.length) return { attempted: true, sent: 0, failed: 0 };
    const context = getCloudflareContext();
    const env = context.env as unknown as Record<string, unknown>;
    const list = items.slice(0, 10).map((item) =>
      \`<li style="margin:0 0 16px"><strong>\${escapeHtml(item.title)}</strong><br><span>\${escapeHtml(item.reason || 'Editorial verification required')}</span><br><a href="\${escapeHtml(item.url)}">Open original source</a><br><small>Discovery ID: \${escapeHtml(item.id)}</small></li>\`,
    ).join('');
    const html = \`<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:680px"><h2>Campus Radar: discoveries need editorial attention</h2><p>\${items.length} new AI-processed discovery item(s) were flagged for human review. They remain private and unpublished.</p><ol>\${list}</ol><p style="color:#666;font-size:12px">AI classification is an aid, not verification. Confirm facts and original sources before publication.</p></div>\`;
    const results = await Promise.allSettled(recipients.map((to) => sendEmail({
      to, subject: \`Campus Radar: \${items.length} discovery item(s) need review\`, html, env,
    })));
    const sent = results.filter((result) => result.status === 'fulfilled').length;
    return { attempted: true, sent, failed: results.length - sent };
  } catch (error) {
    console.error('[intelligence notification] Could not notify editors:', error instanceof Error ? error.message : error);
    return { attempted: true, sent: 0, failed: 1 };
  }
}
