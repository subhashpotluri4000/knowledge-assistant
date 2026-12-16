// ask: answers a question using ONLY the signed-in user's own documents, with citations.
// Steps: sign-in check -> daily limit -> find passages (as the user, so row-level security
// applies) -> ask the AI -> check the answer has real citations -> save it -> return it.
// The AI key lives only in server secrets. No service key is used anywhere.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildPrompt, parseModelJson, finalize, looksLikeAction, NOT_FOUND } from './answer.js'
import { callModel, AiError } from './providers.js'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const DAILY_LIMIT = 30 // questions per user per rolling 24 hours
const EVAL_LIMIT = 100 // extra, separate allowance for the eval runner (one run = 30 questions)
const KEYWORD_WEIGHT = 0.3 // same tuned values as the search function
const SEMANTIC_WEIGHT = 1.0
const PASSAGES = 8

// @ts-ignore Supabase global in the edge runtime
const embedder = new Supabase.ai.Session('gte-small')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const t0 = Date.now()

  const auth = req.headers.get('Authorization') ?? ''
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json({ error: 'Please sign in.' }, 401)

  let body: { question?: string; eval?: boolean }
  try { body = await req.json() } catch { return json({ error: 'Invalid request.' }, 400) }
  const question = String(body.question ?? '').trim().slice(0, 500)
  if (question.length < 2) return json({ error: 'Type a question first.' }, 400)
  // Eval mode (used by the Evals tab): same pipeline, but its own limit, hidden from the chat
  // history, and any proposed action is returned for scoring only and is NEVER saved.
  const isEval = body.eval === true
  const limit = isEval ? EVAL_LIMIT : DAILY_LIMIT

  // Daily limit. Rows are the user's own (row-level security) and cannot be deleted by them.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const { count, error: countErr } = await db.from('answers')
    .select('id', { count: 'exact', head: true }).gte('created_at', since).eq('is_eval', isEval)
  if (countErr) return json({ error: 'Could not check your daily limit.' }, 500)
  if ((count ?? 0) >= limit)
    return json({ error: `${isEval ? 'Eval' : 'Daily'} limit reached (${limit} questions per 24 hours). Please try again later.` }, 429)

  // Find passages as the user.
  const vec = await embedder.run(question, { mean_pool: true, normalize: true })
  const { data: passages, error: searchErr } = await db.rpc('hybrid_search', {
    query_text: question, query_embedding: JSON.stringify(Array.from(vec as number[])), match_count: PASSAGES,
    keyword_weight: KEYWORD_WEIGHT, semantic_weight: SEMANTIC_WEIGHT,
  })
  if (searchErr) return json({ error: 'Search failed. Please try again.' }, 500)

  let result: { status: string; answer: string; citations: unknown[]; action: { kind: string; title: string; payload: Record<string, unknown> } | null }
  let modelText: string | null = null // only returned in eval mode, to explain failures
  let usage = { provider: null as string | null, model: null as string | null, inputTokens: null as number | null, outputTokens: null as number | null }
  if ((!passages || passages.length === 0) && !looksLikeAction(question)) {
    result = { status: 'not_found', answer: NOT_FOUND, citations: [], action: null } // nothing to read: skip the AI, save the cost
  } else {
    try {
      const reply = await callModel(buildPrompt(question, passages ?? []), Deno.env.toObject())
      usage = { provider: reply.provider, model: reply.model, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens }
      modelText = String(reply.text ?? '')
      result = finalize(parseModelJson(reply.text), passages ?? [])
    } catch (e) {
      if (e instanceof AiError) {
        console.error('AI error', e.httpStatus, e.detail)
        return json({ error: e.message }, e.httpStatus)
      }
      console.error('Unexpected', e)
      return json({ error: 'Something went wrong. Please try again.' }, 500)
    }
  }

  // The AI can only PROPOSE an action. It waits as 'pending' until the user approves it in the app.
  if (result.action && !isEval) {
    const { count: waiting } = await db.from('actions').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    if ((waiting ?? 0) >= 20)
      return json({ error: 'Too many actions are waiting for approval. Approve or reject some in the Actions tab first.' }, 409)
  }

  const latency = Date.now() - t0
  const { data: saved, error: saveErr } = await db.from('answers').insert({
    question, answer: result.answer, status: result.status, citations: result.citations,
    provider: usage.provider, model: usage.model, input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens, latency_ms: latency, is_eval: isEval,
  }).select('id, created_at').single()
  if (saveErr) return json({ error: 'Could not save the answer. Please try again.' }, 500)

  let action = null
  if (result.action && isEval) {
    action = { id: null, ...result.action, status: 'not_saved' } // scored by the eval runner, never stored
  } else if (result.action) {
    const { data: a, error: actErr } = await db.from('actions').insert({
      answer_id: saved.id, kind: result.action.kind, title: result.action.title, payload: result.action.payload,
    }).select('id, kind, title, payload, status').single()
    if (actErr) return json({ error: 'Could not prepare the action. Please try again.' }, 500)
    action = a
  }

  return json({
    id: saved.id, created_at: saved.created_at, question,
    status: result.status, answer: result.answer, citations: result.citations, action,
    timing: { total_ms: latency }, remaining_today: Math.max(0, limit - (count ?? 0) - 1),
    usage: { provider: usage.provider, model: usage.model, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens },
    ...(isEval ? { debug: { retrieved: (passages ?? []).map((p: { title: string; page_number: number }) => `${p.title} p.${p.page_number}`), model_text: (modelText ?? '').slice(0, 500) } } : {}),
  })
})
