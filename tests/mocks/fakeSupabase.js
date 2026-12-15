// A tiny in-memory stand-in for Supabase, at the network layer (MSW), so the app's
// real code runs unchanged in tests. (Pattern from ECC's react-testing skill.)
import { http, HttpResponse } from 'msw'

const B = 'http://supabase.test'
export const db = { docs: [], pages: [], files: [], fail: {} }

export function resetDb() {
  db.docs = []; db.pages = []; db.files = []; db.fail = {}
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
