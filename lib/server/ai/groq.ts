import { getCloudflareContext } from '@opennextjs/cloudflare';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
type GroqEnvironment = Record<string, unknown>;
export type GroqMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export class GroqApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryable: boolean,
    public readonly retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'GroqApiError';
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function getGroqConfig() {
  const context = getCloudflareContext();
  const env = context.env as unknown as GroqEnvironment;
  const apiKeyValue = env.GROQ_API_KEY;
  const modelValue = env.GROQ_MODEL;
  const apiKey = (typeof apiKeyValue === 'string' ? apiKeyValue : process.env.GROQ_API_KEY)?.trim();
  const model = (typeof modelValue === 'string' ? modelValue : process.env.GROQ_MODEL)?.trim() || DEFAULT_GROQ_MODEL;
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured for this Cloudflare Worker.');
  return { apiKey, model };
}

/** Server-only Groq chat completion helper. Never expose the API key to a response. */
export async function groqChatCompletion(messages: GroqMessage[], options: { temperature?: number; maxTokens?: number; jsonMode?: boolean; timeoutMs?: number } = {}): Promise<string> {
  const { apiKey, model } = getGroqConfig();
  const response = await fetch(GROQ_BASE_URL + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, temperature: options.temperature ?? 0.1, max_tokens: options.maxTokens ?? 1800,
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 25000),
  });
  if (!response.ok) {
    let providerMessage = '';
    let providerCode = '';
    try {
      const errorPayload = await response.json() as { error?: { message?: string; code?: string; type?: string } };
      providerMessage = errorPayload.error?.message ?? '';
      providerCode = errorPayload.error?.code ?? errorPayload.error?.type ?? '';
    } catch { /* The HTTP status remains sufficient for safe error handling. */ }

    if (response.status === 401 || response.status === 403) {
      throw new GroqApiError('Groq rejected the configured API key. Check the Cloudflare secret.', response.status, false);
    }
    if (response.status === 429) {
      const hardQuota = /billing|quota.?exceeded|hard.?limit|insufficient.?quota/i.test(providerCode + ' ' + providerMessage);
      const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
      const retryable = !hardQuota && (providerCode === 'rate_limit_exceeded' || Boolean(retryAfterMs));
      throw new GroqApiError(
        hardQuota
          ? 'Groq account quota is exhausted. No paid provider will be used as a fallback.'
          : 'Groq rate limit reached. The item can be retried later; no paid provider will be used as a fallback.',
        response.status,
        retryable,
        retryAfterMs,
      );
    }
    throw new GroqApiError('Groq API request failed with HTTP ' + response.status + '.', response.status, response.status >= 500);
  }
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string | null } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('Groq returned an empty completion.');
  return content.trim();
}

/** Checks the key against Groq's models endpoint without exposing the key. */
export async function checkGroqConnection(): Promise<{ model: string; availableModels: string[] }> {
  const { apiKey, model } = getGroqConfig();
  const response = await fetch(GROQ_BASE_URL + '/models', {
    method: 'GET', headers: { Authorization: 'Bearer ' + apiKey }, signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('Groq rejected the configured API key. Check the Cloudflare secret.');
    if (response.status === 429) throw new Error('Groq rate limit reached while checking the connection.');
    throw new Error('Groq connection check failed with HTTP ' + response.status + '.');
  }
  const payload = await response.json() as { data?: Array<{ id?: string }> };
  const availableModels = (payload.data ?? []).map((item) => item.id).filter((id): id is string => typeof id === 'string');
  if (!availableModels.includes(model)) throw new Error('Configured Groq model ' + model + ' is not currently available to this API key.');
  return { model, availableModels };
}