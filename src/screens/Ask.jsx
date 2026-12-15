import { useState } from 'react'
import { searchDocuments } from '../lib/search'

// Phase 2: a search preview that shows exactly which passages the search brain
// finds. Phase 3 turns this into a chat that writes answers from these passages.
export default function Ask() {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null) // { query, results, timing }

  async function submit(e) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const data = await searchDocuments(query)
      setResult({ query: query.trim(), ...data })
    } catch (err) {
      setResult(null) // never leave old results under a new error
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Ask</h1>
        <p className="muted">Search preview (Phase 2). Written answers come in Phase 3.</p>
      </div>

      <form className="search-form" onSubmit={submit} role="search">
        <label className="field">
          <span>Search your documents</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={500}
            placeholder="e.g. How many days of annual leave do we get?" />
        </label>
        <button className="btn btn-primary" disabled={busy || query.trim().length < 2}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>

      {error && <p className="note note-error" role="alert">{error}</p>}

      {result && (
        <div className="results" aria-live="polite">
          <p className="muted">
            {result.results.length === 0
              ? 'No passages found. Upload documents in the Library and build their search index first.'
              : `${result.results.length} passages for “${result.query}” · ${result.timing?.total_ms ?? '?'} ms`}
          </p>
          <ol className="result-list">
            {result.results.map((r) => (
              <li key={r.chunk_id} className="result">
                <p className="result-source"><strong>{r.title}</strong> · page {r.page_number}</p>
                <p className="result-text">{r.content}</p>
                <p className="result-scores">
                  Meaning match {Math.round(r.similarity * 100)}%
                  {' · '}Keyword rank {r.keyword_rank ?? '–'}
                  {' · '}Meaning rank {r.semantic_rank ?? '–'}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
