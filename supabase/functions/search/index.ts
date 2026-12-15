// search: hybrid (keyword + meaning) search over the signed-in user's own passages.
// The question is turned into a meaning vector here, then public.hybrid_search runs
// AS THE USER, so row-level security keeps every user inside their own documents.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Tuned 2026-12-15 on 18 sample questions (tests/search/RESULTS.md): meaning leads,
// keywords break ties and help with exact codes/names.
const KEYWORD_WEIGHT = 0.3
const SEMANTIC_WEIGHT = 1.0

// @ts-ignore Supabase global in the edge runtime
const model = new Supabase.ai.Session('gte-small')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const auth = req.headers.get('Authorization') ?? ''
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json({ error: 'Please sign in.' }, 401)

  let body: { query?: string; k?: number }
  try { body = await req.json() } catch { return json({ error: 'Invalid request.' }, 400) }
  const query = String(body.query ?? '').trim().slice(0, 500)
  if (query.length < 2) return json({ error: 'Type a question first.' }, 400)
  const k = Math.min(20, Math.max(1, Math.floor(Number(body.k) || 8)))

  const t0 = Date.now()
  const vec = await model.run(query, { mean_pool: true, normalize: true })
  const tEmbed = Date.now() - t0
  const { data, error } = await db.rpc('hybrid_search', {
    query_text: query, query_embedding: JSON.stringify(Array.from(vec as number[])), match_count: k,
    keyword_weight: KEYWORD_WEIGHT, semantic_weight: SEMANTIC_WEIGHT,
  })
  if (error) return json({ error: error.message }, 500)
  return json({ results: data, timing: { embed_ms: tEmbed, search_ms: Date.now() - t0 - tEmbed, total_ms: Date.now() - t0 } })
})
