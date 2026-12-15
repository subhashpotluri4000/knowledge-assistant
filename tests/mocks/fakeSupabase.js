// A tiny in-memory stand-in for Supabase, at the network layer (MSW), so the app's
// real code runs unchanged in tests. (Pattern from ECC's react-testing skill.)
import { http, HttpResponse } from 'msw'

const B = 'http://supabase.test'
export const db = { docs: [], pages: [], files: [], fail: {}, calls: { index: 0, search: 0, ask: 0 }, searchResults: [], answers: [], askReply: null, lastAsk: null }

export function resetDb() {
  db.docs = []; db.pages = []; db.files = []; db.fail = {}; db.calls = { index: 0, search: 0, ask: 0 }; db.searchResults = []
  db.answers = []; db.askReply = null; db.lastAsk = null
}

const idFromQuery = (url) => new URL(url).searchParams.get('id')?.replace(/^eq\./, '')

export const handlers = [
  // auth
  http.post(`${B}/auth/v1/token`, async ({ request }) => {
    const body = await request.json()
    if (body.password !== 'correct-horse-9') {
      return HttpResponse.json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, { status: 400 })
    }
    const user = { id: 'user-a', email: body.email, aud: 'authenticated', role: 'authenticated' }
    return HttpResponse.json({ access_token: 'x.y.z', token_type: 'bearer', expires_in: 3600, expires_at: 9999999999, refresh_token: 'r', user })
  }),
  http.post(`${B}/auth/v1/signup`, async ({ request }) => {
    const body = await request.json()
    return HttpResponse.json({ id: 'user-new', email: body.email, aud: 'authenticated', role: 'authenticated', identities: [{}] })
  }),

  http.post(`${B}/auth/v1/logout`, () =>
    db.fail.logout ? HttpResponse.json({ msg: 'server unavailable' }, { status: 503 }) : new HttpResponse(null, { status: 204 })),

  // documents table
  http.get(`${B}/rest/v1/documents`, () => {
    if (db.fail.list) return HttpResponse.json({ message: 'network down' }, { status: 500 })
    return HttpResponse.json([...db.docs].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))
  }),
  http.post(`${B}/rest/v1/documents`, async ({ request }) => {
    const body = await request.json()
    for (const row of [].concat(body)) {
      db.docs.push({ is_sample: false, error: null, created_at: new Date().toISOString(), ...row })
    }
    return new HttpResponse(null, { status: 201 })
  }),
  http.patch(`${B}/rest/v1/documents`, async ({ request }) => {
    const id = idFromQuery(request.url)
    const patch = await request.json()
    db.docs = db.docs.map((d) => (d.id === id ? { ...d, ...patch } : d))
    return new HttpResponse(null, { status: 204 })
  }),
  http.delete(`${B}/rest/v1/documents`, ({ request }) => {
    const id = idFromQuery(request.url)
    db.docs = db.docs.filter((d) => d.id !== id)
    db.pages = db.pages.filter((p) => p.document_id !== id)
    return new HttpResponse(null, { status: 204 })
  }),

  // page text
  http.post(`${B}/rest/v1/doc_pages`, async ({ request }) => {
    db.pages.push(...[].concat(await request.json()))
    return new HttpResponse(null, { status: 201 })
  }),

  // server functions
  // index-document: like the real one, does a little per call and returns a cursor.
  // Here: one page per call, 2 passages per page.
  http.post(`${B}/functions/v1/index-document`, async ({ request }) => {
    db.calls.index++
    if (db.fail.index546 > 0) { db.fail.index546--; return HttpResponse.json({ code: 'WORKER_LIMIT', message: 'CPU limit' }, { status: 546 }) }
    if (db.fail.indexHard) return HttpResponse.json({ error: 'Indexing failed: database unavailable' }, { status: 500 })
    const { document_id: id, page = 1 } = await request.json()
    const doc = db.docs.find((d) => d.id === id)
    if (!doc) return HttpResponse.json({ error: 'Document not found.' }, { status: 404 })
    const maxPage = Math.max(0, ...db.pages.filter((p) => p.document_id === id).map((p) => p.page_number))
    if (page <= maxPage) return HttpResponse.json({ done: false, page: page + 1, chunk: 0, embedded: 2 })
    Object.assign(doc, { status: 'ready', error: null, chunk_count: maxPage * 2, indexed_at: new Date().toISOString() })
    return HttpResponse.json({ done: true, chunk_count: maxPage * 2 })
  }),
  http.post(`${B}/functions/v1/search`, async ({ request }) => {
    db.calls.search++
    db.lastSearch = await request.json()
    if (db.fail.search546 > 0) { db.fail.search546--; return HttpResponse.json({ message: 'CPU limit' }, { status: 546 }) }
    if (db.fail.searchHard) return HttpResponse.json({ error: 'Search is down' }, { status: 500 })
    return HttpResponse.json({ results: db.searchResults, timing: { embed_ms: 120, search_ms: 30, total_ms: 150 } })
  }),

  // saved answers (earlier questions)
  http.get(`${B}/rest/v1/answers`, () => {
    if (db.fail.history) return HttpResponse.json({ message: 'network down' }, { status: 500 })
    return HttpResponse.json([...db.answers].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))
  }),
  // ask: db.askReply is what the AI-backed function would return for the next question.
  http.post(`${B}/functions/v1/ask`, async ({ request }) => {
    db.calls.ask++
    db.lastAsk = await request.json()
    if (db.fail.ask546 > 0) { db.fail.ask546--; return HttpResponse.json({ message: 'CPU limit' }, { status: 546 }) }
    if (db.fail.ask) return HttpResponse.json({ error: db.fail.ask.message }, { status: db.fail.ask.status })
    const reply = { id: `a${db.calls.ask}`, created_at: new Date().toISOString(), question: db.lastAsk.question,
      status: 'not_found', answer: "I couldn't find that in your documents.", citations: [], remaining_today: 29, ...db.askReply }
    return HttpResponse.json(reply)
  }),

  // storage
  http.post(`${B}/storage/v1/object/documents/*`, ({ request }) => {
    if (db.fail.upload) return HttpResponse.json({ statusCode: '500', error: 'Internal', message: 'Storage is down' }, { status: 500 })
    const path = new URL(request.url).pathname.split('/storage/v1/object/documents/')[1]
    db.files.push(path)
    return HttpResponse.json({ Key: 'documents/' + path, Id: path })
  }),
  http.delete(`${B}/storage/v1/object/documents`, async ({ request }) => {
    const { prefixes } = await request.json()
    db.files = db.files.filter((f) => !prefixes.includes(f))
    return HttpResponse.json([])
  }),
]
