// Talks to the AI. One setting (AI_PROVIDER) picks which company answers:
//   gemini  (default) Google Gemini, key in the GEMINI_API_KEY secret
//   gateway           Claude Haiku (or any model) through Vercel AI Gateway, key in AI_GATEWAY_API_KEY
// Keys only ever exist as server secrets. Nothing here is sent to the browser.

export class AiError extends Error {
  constructor(message, { httpStatus = 424, detail = '' } = {}) {
    super(message)
    this.httpStatus = httpStatus // what we tell the browser (429 = busy, 424 = AI problem)
    this.detail = detail
  }
}

const DEFAULTS = { gemini: 'gemini-3.5-flash-lite', gateway: 'anthropic/claude-haiku-5.5' }
const TIMEOUT_MS = 40000

function failFromStatus(status, bodyText) {
  let msg = ''
  try { msg = JSON.parse(bodyText)?.error?.message ?? '' } catch { msg = '' }
  const detail = String(msg || bodyText || '').slice(0, 300)
  if (status === 503 || /high demand|overloaded|unavailable/i.test(detail))
    return new AiError('The AI is busy right now. Please try again in a minute.', { httpStatus: 429, detail })
  if (status === 429) return new AiError('The AI is busy or its usage limit is reached. Please try again in a minute.', { httpStatus: 429, detail })
  if (status === 401 || status === 403 || /api key/i.test(detail))
    return new AiError('The AI key was rejected. The site owner needs to check the key.', { detail })
  if (status === 404) return new AiError('The AI model name was not found. The site owner needs to check the model setting.', { detail })
  return new AiError('The AI service had a problem. Please try again.', { detail })
}

async function post(url, headers, body, fetchFn) {
  let res
  try {
    res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new AiError('The AI took too long to answer. Please try again.', { detail: String(e?.message ?? e) })
  }
  const text = await res.text()
  if (!res.ok) throw failFromStatus(res.status, text)
  try { return JSON.parse(text) } catch { throw new AiError('The AI sent a reply we could not read.', { detail: text.slice(0, 200) }) }
}

async function gemini({ system, user }, env, fetchFn) {
  const key = env.GEMINI_API_KEY
  if (!key) throw new AiError('The AI is not set up yet (no key).', { detail: 'GEMINI_API_KEY missing' })
  const model = env.GEMINI_MODEL || DEFAULTS.gemini
  const data = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.1, maxOutputTokens: 1500, responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', properties: {
          answerable: { type: 'BOOLEAN' }, answer: { type: 'STRING' }, source_ids: { type: 'ARRAY', items: { type: 'INTEGER' } },
          action_kind: { type: 'STRING', enum: ['none', 'task', 'email_draft', 'support_ticket'] },
          action_title: { type: 'STRING' }, action_body: { type: 'STRING' }, action_to: { type: 'STRING' },
          action_priority: { type: 'STRING', enum: ['low', 'medium', 'high'] } },
          required: ['answerable', 'answer', 'action_kind'] },
      },
    }, fetchFn)
  const cand = data?.candidates?.[0]
  const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
  if (!text) {
    const why = data?.promptFeedback?.blockReason || cand?.finishReason || 'empty reply'
    throw new AiError('The AI did not return an answer. Please rephrase and try again.', { detail: String(why) })
  }
  return { text, provider: 'gemini', model,
    inputTokens: data?.usageMetadata?.promptTokenCount ?? null, outputTokens: data?.usageMetadata?.candidatesTokenCount ?? null }
}

async function gateway({ system, user }, env, fetchFn) {
  const key = env.AI_GATEWAY_API_KEY
  if (!key) throw new AiError('The AI is not set up yet (no key).', { detail: 'AI_GATEWAY_API_KEY missing' })
  const model = env.AI_MODEL || DEFAULTS.gateway
  const data = await post('https://ai-gateway.vercel.sh/v1/chat/completions',
    { Authorization: `Bearer ${key}` },
    { model, temperature: 0.1, max_tokens: 900, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, fetchFn)
  const text = data?.choices?.[0]?.message?.content
  if (!text) throw new AiError('The AI did not return an answer. Please rephrase and try again.', { detail: 'empty reply' })
  return { text, provider: 'gateway', model, inputTokens: data?.usage?.prompt_tokens ?? null, outputTokens: data?.usage?.completion_tokens ?? null }
}

export async function callModel(prompt, env, fetchFn = fetch) {
  const provider = (env.AI_PROVIDER || 'gemini').toLowerCase()
  if (provider === 'gemini') return gemini(prompt, env, fetchFn)
  if (provider === 'gateway') return gateway(prompt, env, fetchFn)
  throw new AiError('The AI provider setting is not valid.', { detail: `AI_PROVIDER=${provider}` })
}
