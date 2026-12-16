import { describe, it, expect, vi } from 'vitest'
import { callModel, AiError } from '../../supabase/functions/ask/providers.js'

const ok = (body) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
const bad = (status, body = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }))
const prompt = { system: 'S', user: 'U' }

describe('gemini', () => {
  const env = { GEMINI_API_KEY: 'k-test', GEMINI_MODEL: 'gemini-test' }
  const reply = { candidates: [{ content: { parts: [{ text: '{"answerable":true,"answer":"x [1]"}' }] } }],
    usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 30 } }

  it('sends the key in a header (never in the URL) and returns text and token counts', async () => {
    const f = ok(reply)
    const r = await callModel(prompt, env, f)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent')
    expect(url).not.toContain('k-test')
    expect(init.headers['x-goog-api-key']).toBe('k-test')
    const sent = JSON.parse(init.body)
    expect(sent.systemInstruction.parts[0].text).toBe('S')
    expect(sent.contents[0].parts[0].text).toBe('U')
    expect(sent.generationConfig.responseMimeType).toBe('application/json')
    expect(Object.keys(sent.generationConfig.responseSchema.properties)).toEqual(expect.arrayContaining(['answerable', 'answer', 'source_ids', 'action_kind', 'action_title', 'action_body', 'action_to', 'action_priority']))
    expect(sent.generationConfig.responseSchema.properties.action_kind.enum).toEqual(['none', 'task', 'email_draft', 'support_ticket'])
    expect(r).toMatchObject({ provider: 'gemini', model: 'gemini-test', inputTokens: 900, outputTokens: 30 })
    expect(r.text).toContain('answerable')
  })
  it('ignores "thinking" parts', async () => {
    const r = await callModel(prompt, env, ok({ candidates: [{ content: { parts: [{ text: 'hidden', thought: true }, { text: 'shown' }] } }] }))
    expect(r.text).toBe('shown')
  })
  it('uses a default model when none is set', async () => {
    const f = ok(reply)
    await callModel(prompt, { GEMINI_API_KEY: 'k' }, f)
    expect(f.mock.calls[0][0]).toContain('/models/gemini-3.5-flash-lite:')
  })
  it('explains a missing key without calling out', async () => {
    const f = ok(reply)
    await expect(callModel(prompt, {}, f)).rejects.toThrow(/not set up/)
    expect(f).not.toHaveBeenCalled()
  })
  it.each([
    [429, /busy|limit/, 429],
    [403, /key was rejected/, 424],
    [404, /model name/, 424],
    [500, /had a problem/, 424],
  ])('turns HTTP %i into a plain message', async (status, msg, shown) => {
    const err = await callModel(prompt, env, bad(status, { error: { message: 'internal detail' } })).catch((e) => e)
    expect(err).toBeInstanceOf(AiError)
    expect(err.message).toMatch(msg)
    expect(err.httpStatus).toBe(shown)
  })
  it('turns Google\'s "high demand" (HTTP 503) into a retryable busy message (found in the first real eval run)', async () => {
    const err = await callModel(prompt, env, bad(503, { error: { message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary.' } })).catch((e) => e)
    expect(err.message).toMatch(/busy right now/)
    expect(err.httpStatus).toBe(429)
  })
  it('treats "API key not valid" (HTTP 400) as a key problem', async () => {
    const err = await callModel(prompt, env, bad(400, { error: { message: 'API key not valid. Please pass a valid API key.' } })).catch((e) => e)
    expect(err.message).toMatch(/key was rejected/)
  })
  it('reports a blocked or empty reply', async () => {
    await expect(callModel(prompt, env, ok({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } }))).rejects.toThrow(/did not return/)
  })
  it('reports a timeout', async () => {
    const f = vi.fn(async () => { throw new Error('aborted') })
    await expect(callModel(prompt, env, f)).rejects.toThrow(/too long/)
  })
  it('never puts the key in an error message', async () => {
    const err = await callModel(prompt, env, bad(500, { error: { message: 'oops' } })).catch((e) => e)
    expect(JSON.stringify([err.message, err.detail])).not.toContain('k-test')
  })
})

describe('gateway (Claude Haiku)', () => {
  const env = { AI_PROVIDER: 'gateway', AI_GATEWAY_API_KEY: 'g-test' }
  it('calls the Vercel AI Gateway with the Haiku model and a bearer key', async () => {
    const f = ok({ choices: [{ message: { content: '{"answerable":false,"answer":""}' } }], usage: { prompt_tokens: 1000, completion_tokens: 20 } })
    const r = await callModel(prompt, env, f)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://ai-gateway.vercel.sh/v1/chat/completions')
    expect(init.headers.Authorization).toBe('Bearer g-test')
    const sent = JSON.parse(init.body)
    expect(sent.model).toBe('anthropic/claude-haiku-5.5')
    expect(sent.messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(r).toMatchObject({ provider: 'gateway', inputTokens: 1000, outputTokens: 20 })
  })
  it('needs its own key', async () => {
    await expect(callModel(prompt, { AI_PROVIDER: 'gateway', GEMINI_API_KEY: 'k' }, ok({}))).rejects.toThrow(/not set up/)
  })
})

it('rejects an unknown provider setting', async () => {
  await expect(callModel(prompt, { AI_PROVIDER: 'nope' }, ok({}))).rejects.toThrow(/not valid/)
})
