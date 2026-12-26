import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import { checkGroqConnection } from '@/lib/server/ai/groq';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireRole(['SUPER_ADMIN']);
  } catch (error) {
    const forbidden = error instanceof Error && error.message === 'Forbidden';
    return NextResponse.json(
      { ok: false, error: forbidden ? 'Super Admin access required.' : 'Authentication required.' },
      { status: forbidden ? 403 : 401 },
    );
  }

  try {
    const result = await checkGroqConnection();
    return NextResponse.json({ ok: true, provider: 'groq', model: result.model, message: 'Groq API key is valid and the configured model is available.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Groq connection check failed.';
    return NextResponse.json({ ok: false, provider: 'groq', error: message }, { status: 503 });
  }
}