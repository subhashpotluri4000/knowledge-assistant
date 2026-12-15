import { useCallback, useEffect, useRef, useState } from 'react'
import { listDocuments, uploadDocument, deleteDocument, openDocument, buildIndex } from '../lib/documents'
import { needsIndex } from '../lib/indexing'

const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function Library({ user }) {
  const [docs, setDocs] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [queue, setQueue] = useState([]) // {key, name, stage, error}
  const [drag, setDrag] = useState(false)
  const [indexing, setIndexing] = useState({}) // doc id -> progress text or {error}
  const inputRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      setLoadErr(null)
      setDocs(await listDocuments())
    } catch (e) {
      setLoadErr(e.message)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const setItem = (key, patch) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...patch } : i)))

  async function handleFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    const items = files.map((f) => ({ key: crypto.randomUUID(), name: f.name, stage: 'Waiting…', file: f }))
    setQueue((q) => [...items, ...q])
    for (const it of items) {
      try {
        await uploadDocument(it.file, user.id, (stage, docId) => setItem(it.key, docId ? { stage, docId } : { stage }))
        setQueue((q) => q.filter((i) => i.key !== it.key))
      } catch (e) {
        setItem(it.key, { stage: null, error: e.message })
      }
      refresh()
    }
    if (inputRef.current) inputRef.current.value = ''
  }

  async function remove(doc) {
    if (!window.confirm(`Delete "${doc.title}"? This removes the file and its pages.`)) return
    try {
      await deleteDocument(doc, user.id)
      refresh()
    } catch (e) {
      alert('Could not delete: ' + e.message)
    }
  }

  async function reindex(doc) {
    setIndexing((m) => ({ ...m, [doc.id]: 'Starting…' }))
    try {
      await buildIndex(doc.id, doc.page_count, (t) => setIndexing((m) => ({ ...m, [doc.id]: t })))
      setIndexing((m) => { const n = { ...m }; delete n[doc.id]; return n })
    } catch (e) {
      setIndexing((m) => ({ ...m, [doc.id]: { error: e.message } }))
    }
    refresh()
  }

  async function open(doc) {
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      const url = await openDocument(doc, user.id)
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (e) {
      tab?.close()
      alert('Could not open: ' + e.message)
    }
  }

  const ready = docs?.filter((d) => d.status === 'ready') ?? []
  const pages = ready.reduce((s, d) => s + d.page_count, 0)
  const passages = ready.reduce((s, d) => s + (d.chunk_count || 0), 0)
  const busyIds = new Set(queue.filter((q) => !q.error && q.docId).map((q) => q.docId))

  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Your documents</h1>
        {docs && <p className="muted">{ready.length} ready · {pages} pages · {passages} passages searchable · {docs.length}/15 used</p>}
      </div>

      <div
        className={'dropzone' + (drag ? ' is-drag' : '')}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles(e.dataTransfer.files) }}
      >
        <p className="drop-title">Drag PDFs here, or choose files</p>
        <p className="drop-sub">PDF only · up to 10 MB and 100 pages each · text PDFs (not scans)</p>
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()}>Choose files</button>
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple hidden
          onChange={(e) => handleFiles(e.target.files)} />
      </div>

      {queue.length > 0 && (
        <ul className="queue" aria-live="polite">
          {queue.map((q) => (
            <li key={q.key} className={'queue-item' + (q.error ? ' is-error' : '')}>
              <span className="queue-name">{q.name}</span>
              {q.error ? (
                <span className="queue-stage">{q.error}
                  <button className="link" onClick={() => setQueue((x) => x.filter((i) => i.key !== q.key))}>Dismiss</button>
                </span>
              ) : (
                <span className="queue-stage">{q.stage}</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {loadErr && <p className="note note-error">Couldn't load your documents: {loadErr} <button className="link" onClick={refresh}>Try again</button></p>}

      {docs && docs.length === 0 && queue.length === 0 && (
        <div className="empty">
          <p><strong>No documents yet</strong></p>
          <p>Upload a PDF to begin. Only you can see what you upload.</p>
        </div>
      )}

      {docs && docs.length > 0 && (
        <ul className="doc-grid">
          {docs.map((d) => (
            <li key={d.id} className="doc-card">
              <div className="doc-top">
                <span className={'badge badge-' + d.status}>{d.status === 'ready' ? 'Ready' : d.status === 'failed' ? 'Failed' : 'Processing'}</span>
                {d.is_sample && <span className="badge badge-sample">Sample</span>}
              </div>
              <h2 className="doc-title">{d.title}</h2>
              <p className="doc-meta">
                {d.page_count} pages{d.indexed_at ? ` · ${d.chunk_count} passages` : ''} · {fmtSize(d.size_bytes)} · {fmtDate(d.created_at)}
              </p>
              {d.error && !indexing[d.id] && <p className="doc-error">{d.error}</p>}
              {typeof indexing[d.id] === 'string' && <p className="doc-meta" role="status">{indexing[d.id]}</p>}
              {indexing[d.id]?.error && <p className="doc-error">{indexing[d.id].error}</p>}
              {needsIndex(d) && !indexing[d.id] && !busyIds.has(d.id) && (
                <p className="doc-meta">Not searchable yet.</p>
              )}
              <div className="doc-actions">
                {needsIndex(d) && typeof indexing[d.id] !== 'string' && !busyIds.has(d.id) && (
                  <button className="btn btn-sm btn-primary" onClick={() => reindex(d)}>Build search index</button>
                )}
                {d.status === 'ready' && <button className="btn btn-sm" onClick={() => open(d)}>Open PDF</button>}
                <button className="btn btn-sm" onClick={() => remove(d)}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
