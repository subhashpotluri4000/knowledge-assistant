import { useEffect, useRef, useState } from 'react'
import { askQuestion, listAnswers } from '../lib/ask'
import ActionCard from '../components/ActionCard.jsx'

// Turns "[1]" markers in an answer into small bold markers that match the source list.
function AnswerText({ text }) {
  return (
    <p className="answer-text">
      {text.split(/(\[\d+\])/g).map((part, i) =>
        /^\[\d+\]$/.test(part) ? <strong key={i} className="cite-mark">{part}</strong> : part)}
    </p>
  )
}

function Turn({ item, onAction }) {
  return (
    <article className="turn" aria-label={`Question: ${item.question}`}>
      <p className="turn-question"><span className="turn-who">You</span>{item.question}</p>
      {item.pending && <p className="muted" role="status">Reading your documents…</p>}
      {item.status === 'answered' && (
        <div className="turn-answer">
          <AnswerText text={item.answer} />
          <ol className="cites">
            {item.citations.map((c) => (
              <li key={c.n} className="cite">
                <details>
                  <summary><strong>[{c.n}]</strong> {c.title} · page {c.page}</summary>
                  <blockquote className="cite-quote">{c.quote}</blockquote>
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}
      {item.status === 'action' && (
        <div className="turn-answer">
          <p className="answer-text">{item.answer}</p>
        </div>
      )}
      {item.action && <ActionCard action={item.action} onChange={(a) => onAction(item.id, a)} />}
      {item.status === 'not_found' && (
        <div className="turn-answer turn-none">
          <p className="answer-text">{item.answer}</p>
          <p className="muted">Nothing in your uploaded documents answers this. Try rephrasing, or upload the document that covers it.</p>
        </div>
      )}
    </article>
  )
}

export default function Ask() {
  const [thread, setThread] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [left, setLeft] = useState(null)
  const endRef = useRef(null)

  useEffect(() => {
    let live = true
    listAnswers()
      .then((rows) => live && setThread(rows))
      .catch(() => live && setNotice('Could not load your earlier questions.'))
    return () => { live = false }
  }, [])

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [thread.length])

  const updateAction = (answerId, action) =>
    setThread((t) => t.map((x) => (x.id === answerId ? { ...x, action } : x)))

  async function submit(e) {
    e.preventDefault()
    const q = text.trim()
    if (q.length < 2 || busy) return
    setError(null)
    setBusy(true)
    setThread((t) => [...t, { id: 'pending', question: q, pending: true }])
    try {
      const a = await askQuestion(q)
      setThread((t) => [...t.filter((x) => x.id !== 'pending'), a])
      setLeft(a.remaining_today ?? null)
      setText('')
    } catch (err) {
      setThread((t) => t.filter((x) => x.id !== 'pending')) // never leave a question without an answer on screen
      setError(err.message) // the typed question stays in the box so it can be retried
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Ask</h1>
        <p className="muted">Answers come only from your own documents, with the page each one came from.</p>
      </div>

      {notice && <p className="muted">{notice}</p>}

      <div className="thread" aria-live="polite">
        {thread.length === 0 && !busy && (
          <p className="muted">No questions yet. Try “How many days of annual leave do we get?” after uploading a document in the Library.</p>
        )}
        {thread.map((item) => <Turn key={item.id} item={item} onAction={updateAction} />)}
        <div ref={endRef} />
      </div>

      {error && <p className="note note-error" role="alert">{error}</p>}

      <form className="ask-form" onSubmit={submit}>
        <label className="field">
          <span>Your question</span>
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={500}
            placeholder="e.g. Can I use public wifi for work?" autoComplete="off" />
        </label>
        <button className="btn btn-primary" disabled={busy || text.trim().length < 2}>
          {busy ? 'Thinking…' : 'Ask'}
        </button>
      </form>
      {left !== null && <p className="muted">{left} {left === 1 ? 'question' : 'questions'} left today.</p>}
    </section>
  )
}
