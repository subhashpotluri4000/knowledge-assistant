import { useCallback, useEffect, useState } from 'react'
import ActionCard from '../components/ActionCard.jsx'
import { KIND_LABEL, listActions, listDrafts, listLog, listTasks, listTickets } from '../lib/actions'

const EVENT = { proposed: 'Proposed', approved: 'Approved', rejected: 'Rejected', executed: 'Saved' }
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

export default function Actions() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      const [actions, log, tasks, drafts, tickets] = await Promise.all([listActions(), listLog(), listTasks(), listDrafts(), listTickets()])
      setData({ actions, log, tasks, drafts, tickets })
      setError(null)
    } catch (e) {
      setData(null) // never show half-loaded or old data under an error
      setError(e.message)
    }
  }, [])
  useEffect(() => { load() }, [load])

  if (error) return (
    <section>
      <h1 className="page-title">Actions</h1>
      <p className="note note-error" role="alert">{error}</p>
      <button className="btn" onClick={load}>Try again</button>
    </section>
  )
  if (!data) return <section><h1 className="page-title">Actions</h1><p className="muted">Loading…</p></section>

  const pending = data.actions.filter((a) => a.status === 'pending')
  const title = new Map(data.actions.map((a) => [a.id, a.title]))
  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Actions</h1>
        <p className="muted">The assistant can propose tasks, email drafts and tickets. Nothing happens until you approve. Emails are only ever saved as drafts.</p>
      </div>

      <h2 className="block-title">Waiting for approval ({pending.length})</h2>
      {pending.length === 0
        ? <p className="muted">Nothing is waiting. Ask for one on the Ask tab, for example “Create a task to renew the office insurance”.</p>
        : <div className="stack">{pending.map((a) => <ActionCard key={a.id} action={a} onChange={load} />)}</div>}

      <h2 className="block-title">Saved items</h2>
      <div className="saved">
        <div>
          <h3 className="mini-title">Tasks ({data.tasks.length})</h3>
          <ul className="plain-list">
            {data.tasks.map((t) => <li key={t.id}><strong>{t.title}</strong>{t.details && <span className="muted"> · {t.details}</span>}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="mini-title">Email drafts ({data.drafts.length})</h3>
          <ul className="plain-list">
            {data.drafts.map((d) => <li key={d.id}><strong>{d.subject}</strong><span className="muted"> · to {d.to_address || 'not set'} · draft, not sent</span></li>)}
          </ul>
        </div>
        <div>
          <h3 className="mini-title">Tickets ({data.tickets.length})</h3>
          <ul className="plain-list">
            {data.tickets.map((t) => <li key={t.id}><strong>{t.summary}</strong><span className="muted"> · {t.priority} priority · {t.status}</span></li>)}
          </ul>
        </div>
      </div>

      <h2 className="block-title">Action log</h2>
      {data.log.length === 0 ? <p className="muted">No activity yet.</p> : (
        <div className="table-wrap">
          <table className="log-table">
            <thead><tr><th scope="col">When</th><th scope="col">What happened</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {data.log.map((l) => (
                <tr key={l.id}>
                  <td>{when(l.created_at)}</td>
                  <td>{EVENT[l.event] ?? l.event}{l.detail?.note ? <span className="muted"> · {l.detail.note}</span> : null}</td>
                  <td>{KIND_LABEL[l.detail?.kind] ? `${KIND_LABEL[l.detail.kind]}: ` : ''}{title.get(l.action_id) ?? l.detail?.title ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
