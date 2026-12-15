import { callFunction } from './functions'

export async function searchDocuments(query, k = 8) {
  const q = query.trim()
  if (q.length < 2) throw new Error('Type a question first.')
  return callFunction('search', { query: q.slice(0, 500), k }, { retries: 2 })
}
