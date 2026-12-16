// Fake Supabase for real-browser tests: intercepts every call to http://supabase.test.
export async function fakeSupabase(page, { docs = [], searchResults = [], answers = [], askReply = {}, askFor = null } = {}) {
  const db = { docs: [...docs], pages: [], files: [], indexCalls: 0, searches: [], asks: [], actions: [], log: [], tasks: [], drafts: [], tickets: [], evalRuns: [], evalAsks: [] }
  const json = (route, body, status = 200) =>
    route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
  const idOf = (url) => new URL(url).searchParams.get('id')?.replace(/^eq\./, '')

  await page.route('http://supabase.test/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const m = req.method()
    const p = url.pathname

    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    const cors = { 'access-control-allow-origin': '*' }

    if (p === '/auth/v1/token') {
      const body = req.postDataJSON()
      if (body.password !== 'correct-horse-9') return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) })
      const user = { id: 'user-a', email: body.email, aud: 'authenticated', role: 'authenticated' }
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ access_token: 'x.y.z', token_type: 'bearer', expires_in: 3600, expires_at: 9999999999, refresh_token: 'r', user }) })
    }
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors })
    if (p === '/rest/v1/documents') {
      if (m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify([...db.docs].reverse()) })
      if (m === 'POST') { for (const r of [].concat(req.postDataJSON())) db.docs.push({ is_sample: false, error: null, created_at: new Date().toISOString(), ...r }); return route.fulfill({ status: 201, headers: cors }) }
      if (m === 'PATCH') { const id = idOf(req.url()); const patch = req.postDataJSON(); db.docs = db.docs.map((d) => (d.id === id ? { ...d, ...patch } : d)); return route.fulfill({ status: 204, headers: cors }) }
      if (m === 'DELETE') { const id = idOf(req.url()); db.docs = db.docs.filter((d) => d.id !== id); return route.fulfill({ status: 204, headers: cors }) }
    }
    if (p === '/rest/v1/doc_pages' && m === 'POST') { db.pages.push(...[].concat(req.postDataJSON())); return route.fulfill({ status: 201, headers: cors }) }
    if (p === '/functions/v1/index-document' && m === 'POST') {
      db.indexCalls++
      const { document_id: id, page: pg = 1 } = req.postDataJSON()
      const doc = db.docs.find((d) => d.id === id)
      const maxPage = Math.max(0, ...db.pages.filter((x) => x.document_id === id).map((x) => x.page_number))
      if (pg <= maxPage) return json(route, { done: false, page: pg + 1, chunk: 0 })
      Object.assign(doc, { status: 'ready', error: null, chunk_count: maxPage, indexed_at: new Date().toISOString() })
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ done: true, chunk_count: maxPage }) })
    }
    if (p === '/functions/v1/search' && m === 'POST') {
      db.searches.push(req.postDataJSON())
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ results: searchResults, timing: { total_ms: 210 } }) })
    }
    if (p === '/rest/v1/eval_runs' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify([...db.evalRuns].reverse()) })
    if (p === '/rest/v1/eval_runs' && m === 'POST') { db.evalRuns.push({ id: 'r' + (db.evalRuns.length + 1), created_at: new Date().toISOString(), ...req.postDataJSON() }); return route.fulfill({ status: 201, headers: cors }) }
    if (m === 'HEAD' && ['tasks', 'email_drafts', 'tickets', 'action_log'].some((t) => p === '/rest/v1/' + t)) {
      const n = { tasks: db.tasks, email_drafts: db.drafts, tickets: db.tickets, action_log: db.log }[p.split('/').pop()].length
      return route.fulfill({ status: 200, headers: { ...cors, 'access-control-expose-headers': 'content-range', 'content-range': `*/${n}` } })
    }
    if (p === '/rest/v1/answers' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(answers) })
    if (p === '/rest/v1/actions' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify([...db.actions].reverse()) })
    if (p === '/rest/v1/action_log' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify([...db.log].reverse()) })
    if (p === '/rest/v1/tasks' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(db.tasks) })
    if (p === '/rest/v1/email_drafts' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(db.drafts) })
    if (p === '/rest/v1/tickets' && m === 'GET') return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(db.tickets) })
    if (p === '/rest/v1/rpc/decide_action' && m === 'POST') {
      const { p_action_id: id, p_approve: approve } = req.postDataJSON()
      const a = db.actions.find((x) => x.id === id)
      if (!a || a.status !== 'pending') return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ message: 'This action was already decided.' }) })
      const now = () => new Date(Date.now() + db.log.length * 1000).toISOString()
      a.status = approve ? 'approved' : 'rejected'
      db.log.push({ id: db.log.length + 1, action_id: id, event: a.status, detail: { kind: a.kind, title: a.title }, created_at: now() })
      if (approve) {
        const pl = a.payload ?? {}
        if (a.kind === 'task') db.tasks.push({ id: 't1', title: a.title, details: pl.body ?? '', status: 'open', created_at: now() })
        if (a.kind === 'email_draft') db.drafts.push({ id: 'e1', to_address: pl.to ?? '', subject: a.title, body: pl.body ?? '', created_at: now() })
        if (a.kind === 'support_ticket') db.tickets.push({ id: 'k1', summary: a.title, details: pl.body ?? '', priority: pl.priority ?? 'medium', status: 'open', created_at: now() })
        db.log.push({ id: db.log.length + 1, action_id: id, event: 'executed', detail: { note: a.kind === 'email_draft' ? 'Saved as a draft. Nothing was sent.' : 'Saved.' }, created_at: now() })
      }
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ id, status: a.status, kind: a.kind }) })
    }
    if (p === '/functions/v1/ask' && m === 'POST') {
      const body = req.postDataJSON(); db.asks.push(body)
      if (body.eval) db.evalAsks.push(body.question)
      await new Promise((r) => setTimeout(r, body.eval ? 5 : 150)) // so the "Reading your documents" state is visible
      const reply = { id: 'a' + db.asks.length, created_at: new Date().toISOString(),
        question: body.question, status: 'not_found', answer: "I couldn't find that in your documents.", citations: [], remaining_today: 29, ...askReply, ...(askFor?.(body.question)) }
      if (body.eval) {
        if (reply.action) reply.action = { id: null, status: 'not_saved', payload: {}, ...reply.action }
        return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(reply) })
      }
      if (reply.action) {
        reply.action = { id: 'act' + db.asks.length, status: 'pending', payload: {}, ...reply.action }
        db.actions.push({ ...reply.action, created_at: new Date().toISOString() })
        db.log.push({ id: db.log.length + 1, action_id: reply.action.id, event: 'proposed', detail: { kind: reply.action.kind, title: reply.action.title }, created_at: new Date().toISOString() })
      }
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(reply) })
    }
    if (p.startsWith('/storage/v1/object/documents/') && m === 'POST') {
      const path = p.split('/storage/v1/object/documents/')[1]; db.files.push(path)
      return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ Key: 'documents/' + path }) })
    }
    if (p === '/storage/v1/object/documents' && m === 'DELETE') return route.fulfill({ headers: cors, contentType: 'application/json', body: '[]' })
    return json(route, { message: `Unexpected request in test: ${m} ${p}` }, 599)
  })
  return db
}

export async function signIn(page) {
  await page.goto('/')
  await page.getByLabel('Email').fill('a@northwind.example')
  await page.getByLabel('Password').fill('correct-horse-9')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Your documents' }).waitFor()
}
