import { getCloudflareContext } from '@opennextjs/cloudflare';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
type GroqEnvironment = Record<string, unknown>;
export type GroqMessage = { role: 'system' | 'user' | 'assistant'; content: string };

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
    if (response.status === 401 || response.status === 403) throw new Error('Groq rejected the configured API key. Check the Cloudflare secret.');
    if (response.status === 429) throw new Error('Groq rate limit or quota reached. No paid provider will be used as a fallback.');
    throw new Error('Groq API request failed with HTTP ' + response.status + '.');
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