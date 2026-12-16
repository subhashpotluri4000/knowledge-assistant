// A tiny in-memory stand-in for Supabase, at the network layer (MSW), so the app's
// real code runs unchanged in tests. (Pattern from ECC's react-testing skill.)
import { http, HttpResponse } from 'msw'

const B = 'http://supabase.test'
export const db = { docs: [], pages: [], files: [], fail: {}, calls: { index: 0, search: 0, ask: 0 }, searchResults: [], answers: [], askReply: null, lastAsk: null,
  actions: [], log: [], tasks: [], drafts: [], tickets: [], evalRuns: [], askFor: null, evalAsks: [] }

export function resetDb() {
  db.docs = []; db.pages = []; db.files = []; db.fail = {}; db.calls = { index: 0, search: 0, ask: 0 }; db.searchResults = []
  db.answers = []; db.askReply = null; db.lastAsk = null
  db.actions = []; db.log = []; db.tasks = []; db.drafts = []; db.tickets = []
  db.evalRuns = []; db.askFor = null; db.evalAsks = []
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
  http.get(`${B}/rest/v1/answers`, ({ request }) => {
    if (db.fail.history) return HttpResponse.json({ message: 'network down' }, { status: 500 })
    db.lastHistoryQuery = new URL(request.url).search
    const onlyChat = new URL(request.url).searchParams.get('is_eval') === 'eq.false'
    return HttpResponse.json([...db.answers].filter((a) => !(onlyChat && a.is_eval)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))
  }),
  // eval runs, and row counts (HEAD requests) used to prove an eval run saved nothing
  http.get(`${B}/rest/v1/eval_runs`, () => {
    if (db.fail.evalRuns) return HttpResponse.json({ message: 'eval runs unavailable' }, { status: 500 })
    return HttpResponse.json([...db.evalRuns].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))
  }),
  http.post(`${B}/rest/v1/eval_runs`, async ({ request }) => {
    if (db.fail.evalSave) return HttpResponse.json({ message: 'could not save' }, { status: 500 })
    db.evalRuns.push({ id: 'r' + (db.evalRuns.length + 1), created_at: new Date().toISOString(), ...(await request.json()) })
    return new HttpResponse(null, { status: 201 })
  }),
  ...[['tasks', 'tasks'], ['email_drafts', 'drafts'], ['tickets', 'tickets'], ['action_log', 'log']].map(([table, key]) =>
    http.head(`${B}/rest/v1/${table}`, () => new HttpResponse(null, { status: 200, headers: { 'content-range': `*/${db[key].length}` } }))),
  // actions: the fake follows the same rules as the real database function decide_action()
  http.get(`${B}/rest/v1/actions`, () => {
    if (db.fail.actions) return HttpResponse.json({ message: 'actions are unavailable' }, { status: 500 })
    return HttpResponse.json([...db.actions].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))
  }),
  http.get(`${B}/rest/v1/action_log`, () => HttpResponse.json([...db.log].reverse())),
  http.get(`${B}/rest/v1/tasks`, () => HttpResponse.json(db.tasks)),
  http.get(`${B}/rest/v1/email_drafts`, () => HttpResponse.json(db.drafts)),
  http.get(`${B}/rest/v1/tickets`, () => HttpResponse.json(db.tickets)),
  http.post(`${B}/rest/v1/rpc/decide_action`, async ({ request }) => {
    const { p_action_id: id, p_approve: approve } = await request.json()
    db.calls.decide = (db.calls.decide ?? 0) + 1
    const a = db.actions.find((x) => x.id === id)
    if (!a) return HttpResponse.json({ message: 'Action not found.' }, { status: 400 })
    if (a.status !== 'pending') return HttpResponse.json({ message: 'This action was already decided.' }, { status: 400 })
    const at = () => new Date(Date.now() + db.log.length).toISOString()
    a.status = approve ? 'approved' : 'rejected'; a.decided_at = at()
    db.log.push({ id: db.log.length + 1, action_id: id, event: a.status, detail: { kind: a.kind, title: a.title }, created_at: at() })
    let saved_in = null
    if (approve) {
      const p = a.payload ?? {}
      if (a.kind === 'task') { db.tasks.push({ id: 't' + id, title: a.title, details: p.body ?? '', status: 'open', created_at: at() }); saved_in = 'tasks' }
      else if (a.kind === 'email_draft') { db.drafts.push({ id: 'e' + id, to_address: p.to ?? '', subject: a.title, body: p.body ?? '', created_at: at() }); saved_in = 'email_drafts' }
      else { db.tickets.push({ id: 'k' + id, summary: a.title, details: p.body ?? '', priority: p.priority ?? 'medium', status: 'open', created_at: at() }); saved_in = 'tickets' }
      db.log.push({ id: db.log.length + 1, action_id: id, event: 'executed', detail: { saved_in, note: a.kind === 'email_draft' ? 'Saved as a draft. Nothing was sent.' : 'Saved.' }, created_at: at() })
    }
    return HttpResponse.json({ id, status: a.status, kind: a.kind, saved_in })
  }),
  // ask: db.askReply is what the AI-backed function would return for the next question.
  http.post(`${B}/functions/v1/ask`, async ({ request }) => {
    db.calls.ask++
    db.lastAsk = await request.json()
    if (db.lastAsk.eval) db.evalAsks.push(db.lastAsk.question)
    if (db.fail.ask546 > 0) { db.fail.ask546--; return HttpResponse.json({ message: 'CPU limit' }, { status: 546 }) }
    if (db.fail.ask) return HttpResponse.json({ error: db.fail.ask.message }, { status: db.fail.ask.status })
    const reply = { id: `a${db.calls.ask}`, created_at: new Date().toISOString(), question: db.lastAsk.question,
      status: 'not_found', answer: "I couldn't find that in your documents.", citations: [], remaining_today: 29, ...db.askReply, ...(db.askFor?.(db.lastAsk.question)) }
    if (db.lastAsk.eval) {
      // like the real function: eval mode returns a proposed action for scoring, but never saves it
      if (reply.action) reply.action = { id: null, status: 'not_saved', payload: {}, ...reply.action }
      return HttpResponse.json(reply)
    }
    if (reply.action) {
      reply.action = { status: 'pending', payload: {}, id: `act${db.calls.ask}`, ...reply.action }
      db.actions.push({ ...reply.action, created_at: new Date().toISOString(), decided_at: null })
      db.log.push({ id: db.log.length + 1, action_id: reply.action.id, event: 'proposed', detail: { kind: reply.action.kind, title: reply.action.title }, created_at: new Date().toISOString() })
    }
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
