'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

const DESKS = [
  { value: 'CAMPUS_PULSE', label: 'Campus Pulse' },
  { value: 'NIGERIA_WATCH', label: 'Nigeria Watch' },
  { value: 'OPPORTUNITIES_RADAR', label: 'Opportunities Radar' },
  { value: 'GLOBAL_WATCH', label: 'Global Watch' },
  { value: 'STORY_OPPORTUNITIES', label: 'Story Opportunities' },
] as const;
const SOURCE_TYPES = ['RSS', 'WEBSITE', 'SEARCH', 'NEWS', 'SOCIAL', 'NEWSLETTER', 'SUBMISSION', 'API'] as const;
type Source = { id: string; name: string; sourceType: string; desk: string[]; url: string; organisation: string | null; trustScore: number; enabled: boolean; pollIntervalMinutes: number; lastCheckedAt: string | null; lastSuccessAt: string | null; lastError: string | null; createdAt: string };
type Draft = { name: string; sourceType: string; desk: string[]; url: string; organisation: string; trustScore: number; enabled: boolean; pollIntervalMinutes: number };
const empty: Draft = { name: '', sourceType: 'RSS', desk: ['OPPORTUNITIES_RADAR'], url: '', organisation: '', trustScore: 50, enabled: true, pollIntervalMinutes: 180 };
type ApiResult<T> = { data?: T; error?: string };

export default function IntelligenceSourcesPage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [runningDiscovery, setRunningDiscovery] = useState(false);
  const [processingAi, setProcessingAi] = useState(false);
  const [aiResult, setAiResult] = useState<{ status: string; candidates: number; processed: number; flaggedForAttention: number; failed: number; rateLimited: boolean; failures: Array<{ title: string; error: string }>; notification: { attempted: boolean; sent: number; failed: number }; message: string } | null>(null);
  const [lastRun, setLastRun] = useState<{ runId: string; status: string; sourcesChecked: number; pagesFetched: number; itemsDiscovered: number; itemsNew: number; errorCount: number; errors: Array<{ source: string; error: string }> } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/admin/intelligence/sources', { cache: 'no-store' });
      const result = await response.json() as ApiResult<Source[]>;
      if (!response.ok) throw new Error(result.error || 'Could not load sources');
      setSources(result.data ?? []);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load sources'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function resetForm() { setDraft(empty); setEditing(null); }
  function startEdit(source: Source) {
    setEditing(source.id);
    setDraft({ name: source.name, sourceType: source.sourceType, desk: source.desk, url: source.url, organisation: source.organisation ?? '', trustScore: source.trustScore, enabled: source.enabled, pollIntervalMinutes: source.pollIntervalMinutes });
    setMessage('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function toggleDesk(desk: string) {
    setDraft(current => ({ ...current, desk: current.desk.includes(desk) ? current.desk.filter(value => value !== desk) : [...current.desk, desk] }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch(editing ? `/api/admin/intelligence/sources/${editing}` : '/api/admin/intelligence/sources', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, organisation: draft.organisation.trim() || null }),
      });
      const result = await response.json() as ApiResult<Source>;
      if (!response.ok || !result.data) throw new Error(result.error || 'Could not save source');
      setMessage(editing ? 'Source updated.' : 'Source added.');
      resetForm();
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save source'); }
    finally { setSaving(false); }
  }

  async function runDiscovery() {
    setRunningDiscovery(true); setError(''); setMessage(''); setLastRun(null);
    try {
      const response = await fetch('/api/admin/intelligence/discover', { method: 'POST' });
      const result = await response.json() as { runId?: string; status?: string; sourcesChecked?: number; pagesFetched?: number; itemsDiscovered?: number; itemsNew?: number; errorCount?: number; errors?: Array<{ source: string; error: string }>; error?: string };
      if (!response.ok || !result.runId) throw new Error(result.error || 'Discovery run could not be completed');
      const summary = { runId: result.runId, status: result.status ?? 'UNKNOWN', sourcesChecked: result.sourcesChecked ?? 0, pagesFetched: result.pagesFetched ?? 0, itemsDiscovered: result.itemsDiscovered ?? 0, itemsNew: result.itemsNew ?? 0, errorCount: result.errorCount ?? 0, errors: result.errors ?? [] };
      setLastRun(summary);
      setMessage(summary.status === 'FAILED' ? 'RSS discovery failed. Check the source errors below.' : 'RSS discovery run completed. No content was published.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Discovery run failed'); }
    finally { setRunningDiscovery(false); }
  }

  async function processWithAi() {
    setProcessingAi(true); setError(''); setMessage(''); setAiResult(null);
    try {
      const response = await fetch('/api/admin/intelligence/process', { method: 'POST' });
      const result = await response.json() as { status?: string; candidates?: number; processed?: number; flaggedForAttention?: number; failed?: number; rateLimited?: boolean; results?: Array<{ title: string; error?: string }>; notification?: { attempted: boolean; sent: number; failed: number }; message?: string; error?: string };
      if (!response.ok) throw new Error(result.error || 'AI processing could not be completed');
      const summary = { status: result.status ?? 'UNKNOWN', candidates: result.candidates ?? 0, processed: result.processed ?? 0, flaggedForAttention: result.flaggedForAttention ?? 0, failed: result.failed ?? 0, rateLimited: result.rateLimited ?? false, failures: (result.results ?? []).filter(item => item.error).map(item => ({ title: item.title, error: item.error! })), notification: result.notification ?? { attempted: false, sent: 0, failed: 0 }, message: result.message ?? 'Processing completed.' };
      setAiResult(summary); setMessage(summary.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'AI processing failed'); }
    finally { setProcessingAi(false); }
  }
  async function toggleEnabled(source: Source) {
    setError(''); setMessage('');
    try {
      const response = await fetch(`/api/admin/intelligence/sources/${source.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !source.enabled }) });
      const result = await response.json() as ApiResult<Source>;
      if (!response.ok || !result.data) throw new Error(result.error || 'Could not update source');
      setSources(current => current.map(item => item.id === source.id ? result.data! : item));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update source'); }
  }

  return (
    <main className="min-h-screen bg-white px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8">
          <p className="text-sm font-medium uppercase tracking-wide text-gray-500">Campus Radar Intelligence Desk</p>
          <h1 className="mt-2 text-3xl font-bold text-black">Source registry</h1>
          <p className="mt-2 max-w-3xl text-gray-600">Manage the websites, feeds and public channels the discovery engine is allowed to monitor. Adding a source registers it; it does not start crawling yet.</p>
        </div>

        {error && <p role="alert" className="mb-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="mb-5 rounded-lg bg-gray-100 p-4 text-sm text-gray-700">{message}</p>}

        <section className="mb-8 rounded-xl border border-gray-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div><h2 className="text-lg font-semibold">RSS discovery</h2><p className="mt-1 text-sm text-gray-600">Manually check registered RSS sources that are due. New items remain private and unverified.</p></div>
            <button type="button" onClick={() => void runDiscovery()} disabled={runningDiscovery || !sources.some(source => source.enabled && source.sourceType === 'RSS')} className="rounded-lg bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{runningDiscovery ? 'Running discovery...' : 'Run RSS discovery'}</button>
          </div>
          {lastRun && <div className="mt-4 rounded-lg bg-gray-50 p-4 text-sm">
            <p className="font-semibold">Last run: {lastRun.status}</p>
            <p className="mt-1 text-gray-700">{lastRun.sourcesChecked} sources checked · {lastRun.pagesFetched} feeds fetched · {lastRun.itemsDiscovered} items found · {lastRun.itemsNew} new items · {lastRun.errorCount} errors</p>
            <p className="mt-1 break-all text-xs text-gray-500">Run ID: {lastRun.runId}</p>
            {lastRun.errors.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-red-700">{lastRun.errors.map((item, index) => <li key={`${item.source}-${index}`}>{item.source}: {item.error}</li>)}</ul>}
          </div>}
        </section>

        <section className="mb-8 rounded-xl border border-gray-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div><h2 className="text-lg font-semibold">AI extraction and classification</h2><p className="mt-1 max-w-2xl text-sm text-gray-600">Use Groq to structure newly discovered items, assess student relevance and flag uncertain or incomplete records. Processing is manual and limited to 3 items per run.</p></div>
            <button type="button" onClick={() => void processWithAi()} disabled={processingAi} className="rounded-lg bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{processingAi ? 'Processing with AI...' : 'Process discoveries with AI'}</button>
          </div>
          {aiResult && <div className="mt-4 rounded-lg bg-gray-50 p-4 text-sm">
            <p className="font-semibold">AI processing: {aiResult.status}</p>
            <p className="mt-1 text-gray-700">{aiResult.processed} of {aiResult.candidates} discoveries classified · {aiResult.flaggedForAttention} flagged for editor attention · {aiResult.failed} failed</p>
            {aiResult.notification.attempted && <p className="mt-1 text-gray-600">Editor email notifications: {aiResult.notification.sent} sent · {aiResult.notification.failed} failed</p>}
            {aiResult.rateLimited && <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">Groq rate or quota limit reached. Successfully classified items are saved; failed items remain queued and can be retried later. No paid fallback was used.</p>}
            {aiResult.failures.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-red-700">{aiResult.failures.map((item, index) => <li key={item.title + index}><span className="font-medium">{item.title}:</span> {item.error}</li>)}</ul>}
            <p className="mt-2 text-xs text-gray-500">All classified items remain private, pending review and unverified. Nothing is published.</p>
          </div>}
        </section>

        <section className="rounded-xl border border-gray-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{editing ? 'Edit source' : 'Register a source'}</h2>
            {editing && <button type="button" onClick={resetForm} className="text-sm underline">Cancel editing</button>}
          </div>
          <form onSubmit={save} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Source name<input required minLength={2} maxLength={120} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" placeholder="e.g. FUNAAB official news" /></label>
            <label className="text-sm font-medium">Source type<select value={draft.sourceType} onChange={e => setDraft({ ...draft, sourceType: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">{SOURCE_TYPES.map(type => <option key={type}>{type}</option>)}</select></label>
            <label className="text-sm font-medium sm:col-span-2">Source URL<input required type="url" value={draft.url} onChange={e => setDraft({ ...draft, url: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" placeholder="https://" /></label>
            <label className="text-sm font-medium">Organisation<input value={draft.organisation} onChange={e => setDraft({ ...draft, organisation: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" placeholder="Optional" /></label>
            <label className="text-sm font-medium">Source trust score: {draft.trustScore}/100<input type="range" min="0" max="100" step="5" value={draft.trustScore} onChange={e => setDraft({ ...draft, trustScore: Number(e.target.value) })} className="mt-3 w-full" /><span className="mt-1 block text-xs font-normal text-gray-500">Editorial assessment, not an AI confidence score.</span></label>
            <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Editorial desks</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{DESKS.map(desk => <label key={desk.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.desk.includes(desk.value)} onChange={() => toggleDesk(desk.value)} />{desk.label}</label>)}</div></fieldset>
            <label className="text-sm font-medium">Check interval<select value={draft.pollIntervalMinutes} onChange={e => setDraft({ ...draft, pollIntervalMinutes: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"><option value={60}>Every hour</option><option value={180}>Every 3 hours</option><option value={360}>Every 6 hours</option><option value={720}>Every 12 hours</option><option value={1440}>Daily</option><option value={10080}>Weekly</option></select></label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium"><input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />Enabled for future discovery</label>
            <div className="sm:col-span-2"><button disabled={saving || draft.desk.length === 0} className="rounded-lg bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving...' : editing ? 'Save changes' : 'Add source'}</button></div>
          </form>
        </section>

        <section className="mt-10">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold">Registered sources</h2><p className="text-sm text-gray-500">{sources.length} source{sources.length === 1 ? '' : 's'} registered</p></div><button onClick={() => void load()} disabled={loading} className="text-sm font-medium underline">Refresh</button></div>
          {loading ? <p className="text-sm text-gray-500">Loading sources...</p> : sources.length === 0 ? <p className="rounded-xl border border-gray-200 p-6 text-sm text-gray-500">No sources registered yet.</p> : <div className="divide-y rounded-xl border border-gray-200">
            {sources.map(source => <article key={source.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap gap-2 text-xs"><span className={`rounded-full px-2 py-1 ${source.enabled ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{source.enabled ? 'Enabled' : 'Paused'}</span><span className="rounded-full bg-gray-100 px-2 py-1">{source.sourceType}</span><span className="rounded-full bg-gray-100 px-2 py-1">Trust {source.trustScore}/100</span></div>
                <h3 className="mt-2 font-semibold">{source.name}</h3>
                {source.organisation && <p className="text-sm text-gray-600">{source.organisation}</p>}
                <a href={source.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-sm text-blue-700 underline">{source.url}</a>
                <p className="mt-2 text-xs text-gray-500">{source.desk.map(value => DESKS.find(item => item.value === value)?.label ?? value).join(' · ')} · Every {source.pollIntervalMinutes >= 1440 ? `${source.pollIntervalMinutes / 1440} day(s)` : `${source.pollIntervalMinutes / 60} hour(s)`}</p>
                <p className="mt-1 text-xs text-gray-500">Last checked: {source.lastCheckedAt ? new Date(source.lastCheckedAt).toLocaleString() : 'Not checked yet'}{source.lastSuccessAt ? ` · Last successful: ${new Date(source.lastSuccessAt).toLocaleString()}` : ''}</p>
                {source.lastError && <p className="mt-1 text-xs text-red-700">Last error: {source.lastError}</p>}
              </div>
              <div className="flex shrink-0 gap-2"><button onClick={() => startEdit(source)} className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold">Edit</button><button onClick={() => void toggleEnabled(source)} className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold">{source.enabled ? 'Pause' : 'Enable'}</button></div>
            </article>)}
          </div>}
        </section>
      </div>
    </main>
  );
}
