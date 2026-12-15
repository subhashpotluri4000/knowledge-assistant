import { supabase } from './supabase'
import { indexDocument } from './indexing'
// The PDF reader is big, so it is loaded only when someone uploads.
const MAX_BYTES = 10 * 1024 * 1024

export async function listDocuments() {
  const { data, error } = await supabase
    .from('documents')
    .select('id,title,size_bytes,page_count,status,error,is_sample,created_at,chunk_count,indexed_at')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

function cleanTitle(name) {
  return name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Untitled'
}

// Upload flow: check file -> read pages in the browser -> save row -> save file ->
// save page text -> build the search index (the server marks it ready when done).
export async function uploadDocument(file, userId, onStage) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!isPdf) throw new Error('Only PDF files can be uploaded.')
  if (file.size > MAX_BYTES) throw new Error('This file is over 10 MB.')
  if (file.size === 0) throw new Error('This file is empty.')

  onStage?.('Reading pages…')
  const { extractPages } = await import('./pdf')
  const pages = await extractPages(file, (n, total) => onStage?.(`Reading page ${n} of ${total}…`))
  const textChars = pages.reduce((s, p) => s + p.content.length, 0)

  const id = crypto.randomUUID()
  const path = `${userId}/${id}.pdf`
  const title = cleanTitle(file.name)

  onStage?.('Saving…', id)
  const { error: insErr } = await supabase.from('documents').insert({
    id, title, file_path: path, size_bytes: file.size, page_count: pages.length, status: 'processing',
  })
  if (insErr) throw new Error(insErr.message)

  try {
    if (textChars < 20) {
      throw new Error('No readable text found. This looks like a scanned image PDF.')
    }
    const { error: upErr } = await supabase.storage
      .from('documents')
      .upload(path, file, { contentType: 'application/pdf', upsert: false })
    if (upErr) throw new Error(upErr.message)

    onStage?.('Saving page text…', id)
    const rows = pages.map((p) => ({ document_id: id, page_number: p.page_number, content: p.content }))
    for (let i = 0; i < rows.length; i += 25) {
      const { error } = await supabase.from('doc_pages').insert(rows.slice(i, i + 25))
      if (error) throw new Error(error.message)
    }
  } catch (e) {
    await supabase.from('documents').update({ status: 'failed', error: String(e.message).slice(0, 300) }).eq('id', id)
    throw e
  }
  await buildIndex(id, pages.length, (t) => onStage?.(t, id))
}

// Builds (or rebuilds) the search index. If it fails, the pages stay saved and the
// document shows "Indexing failed" with a button to try again.
export async function buildIndex(id, pageCount, onStage) {
  try {
    return await indexDocument(id, pageCount, onStage)
  } catch (e) {
    const msg = /^Indexing/.test(e.message) ? e.message : 'Indexing failed: ' + e.message
    await supabase.from('documents').update({ status: 'failed', error: msg.slice(0, 300) }).eq('id', id)
    throw new Error(msg)
  }
}

export async function deleteDocument(doc, userId) {
  await supabase.storage.from('documents').remove([`${userId}/${doc.id}.pdf`])
  const { error } = await supabase.from('documents').delete().eq('id', doc.id)
  if (error) throw new Error(error.message)
}

export async function openDocument(doc, userId) {
  const { data, error } = await supabase.storage
    .from('documents')
    .createSignedUrl(`${userId}/${doc.id}.pdf`, 60)
  if (error) throw new Error(error.message)
  return data.signedUrl
}
