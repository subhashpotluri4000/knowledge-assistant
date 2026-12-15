// Fake Supabase for real-browser tests: intercepts every call to http://supabase.test.
export async function fakeSupabase(page, { docs = [] } = {}) {
  const db = { docs: [...docs], pages: [], files: [] }
  const json = (route, body, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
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
  await page.getByLabel('Email').fill('a@lumora.example')
  await page.getByLabel('Password').fill('correct-horse-9')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Your documents' }).waitFor()
}
