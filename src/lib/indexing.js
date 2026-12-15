import { callFunction } from './functions'

// Builds the search index for one document. The server does a little work per call
// (it has a 2-second compute limit), so we keep calling with the returned cursor.
export async function indexDocument(documentId, pageCount, onProgress) {
  let cursor = { page: 1, chunk: 0 }
  for (let calls = 0; calls < 2000; calls++) {
    onProgress?.(`Indexing page ${Math.min(cursor.page, pageCount || cursor.page)} of ${pageCount || '?'}…`)
    const res = await callFunction('index-document', { document_id: documentId, ...cursor })
    if (res?.done) return res
    cursor = { page: res.page, chunk: res.chunk }
  }
  throw new Error('Indexing took too many steps.')
}

export function needsIndex(doc) {
  if (doc.indexed_at) return false
  if (doc.status === 'ready' || doc.status === 'processing') return true
  return doc.status === 'failed' && /^Indexing/.test(doc.error || '')
}
