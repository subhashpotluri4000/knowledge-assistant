// index-document: turns a document's saved page text into searchable passages.
// Runs as the signed-in user (their token is passed through), so row-level
// security still decides what it can read and write. No secret keys are used.
//
// Supabase limits each call to 2 seconds of CPU. Measured 2026-12-15: one ~600-character
// passage takes ~0.75 s on average and up to ~1.4 s on a cold start. So each call embeds
// passages only until 0.5 s have been used (usually 1-2), returns a "cursor", and the app
// keeps calling until `done` is true. Every write is an upsert, so a retried call is safe.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { chunkPage, embedText } from './chunk.js'

const TIME_BUDGET_MS = 500 // stop starting new passages after this much time in one call
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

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

  let body: { document_id?: string; page?: number; chunk?: number }
  try { body = await req.json() } catch { return json({ error: 'Invalid request.' }, 400) }
  const docId = String(body.document_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(docId)) return json({ error: 'Invalid document id.' }, 400)
  let page = Math.max(1, Math.floor(Number(body.page) || 1))
  let chunk = Math.max(0, Math.floor(Number(body.chunk) || 0))

  // Row-level security: this only finds the document if it belongs to the caller.
  const { data: doc } = await db.from('documents').select('id,title,page_count').eq('id', docId).maybeSingle()
  if (!doc) return json({ error: 'Document not found.' }, 404)

  const { data: pages, error: pErr } = await db.from('doc_pages').select('page_number,content')
    .eq('document_id', docId).gte('page_number', page).order('page_number').limit(10)
  if (pErr) return json({ error: pErr.message }, 500)

  const t0 = Date.now()
  let embedded = 0
  try {
    for (const p of pages ?? []) {
      if (p.page_number > page) { page = p.page_number; chunk = 0 }
      const parts = chunkPage(p.content)
      if (chunk === 0) {
        // re-indexing: clear passages left over from an older cut of this page
        const { error } = await db.from('chunks').delete().eq('document_id', docId)
          .eq('page_number', p.page_number).gte('chunk_index', parts.length)
        if (error) throw error
      }
      while (chunk < parts.length) {
        if (embedded > 0 && Date.now() - t0 > TIME_BUDGET_MS) return json({ done: false, page, chunk, embedded, ms: Date.now() - t0 })
        const vec = await model.run(embedText(doc.title, parts[chunk]), { mean_pool: true, normalize: true })
        const { error } = await db.from('chunks').upsert({
          document_id: docId, page_number: p.page_number, chunk_index: chunk,
          content: parts[chunk], embedding: JSON.stringify(Array.from(vec as number[])),
        }, { onConflict: 'document_id,page_number,chunk_index' })
        if (error) throw error
        chunk++
        embedded++
      }
      page = p.page_number + 1
      chunk = 0
    }
    if ((pages ?? []).length === 10) return json({ done: false, page, chunk: 0, embedded, ms: Date.now() - t0 })

    // finished: count passages and mark the document searchable
    const { count } = await db.from('chunks').select('id', { count: 'exact', head: true }).eq('document_id', docId)
    const { error: uErr } = await db.from('documents')
      .update({ status: 'ready', error: null, chunk_count: count ?? 0, indexed_at: new Date().toISOString() })
      .eq('id', docId)
    if (uErr) throw uErr
    return json({ done: true, chunk_count: count ?? 0, embedded, ms: Date.now() - t0 })
  } catch (e) {
    return json({ error: 'Indexing failed: ' + ((e as Error).message ?? 'unknown error') }, 500)
  }
})
