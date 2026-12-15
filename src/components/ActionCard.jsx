import { useState } from 'react'
import { decideAction, KIND_LABEL } from '../lib/actions'

const RESULT = {
  approved: { task: 'Approved. Saved as a task.', email_draft: 'Approved. Saved as a draft. Nothing was sent.', support_ticket: 'Approved. Ticket logged.' },
  rejected: 'Rejected. Nothing was saved.',
}

// A proposed action. Nothing happens until Approve is pressed.
export default function ActionCard({ action, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const p = action.payload ?? {}

  async function decide(approve) {
    setBusy(true)
    setError(null)
    try {
      const r = await decideAction(action.id, approve)
      onChange?.({ ...action, status: r.status })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="action-card" aria-label={`Proposed ${KIND_LABEL[action.kind] ?? 'action'}: ${action.title}`}>
      <p className="action-kind">{KIND_LABEL[action.kind] ?? action.kind} · {action.status === 'pending' ? 'waiting for your approval' : action.status}</p>
      <p className="action-title">{action.title}</p>
      <dl className="action-fields">
        {action.kind === 'email_draft' && (<><dt>To</dt><dd>{p.to || 'Not set'}</dd></>)}
        {action.kind === 'support_ticket' && (<><dt>Priority</dt><dd>{p.priority ?? 'medium'}</dd></>)}
        {p.body && (<><dt>{action.kind === 'email_draft' ? 'Message' : 'Details'}</dt><dd className="action-body">{p.body}</dd></>)}
      </dl>
      {action.status === 'pending' ? (
        <div className="action-buttons">
          <button className="btn btn-primary" onClick={() => decide(true)} disabled={busy}>Approve</button>
          <button className="btn" onClick={() => decide(false)} disabled={busy}>Reject</button>
          <span className="muted">Nothing happens until you approve.</span>
        </div>
      ) : (
        <p className="muted" role="status">{action.status === 'approved' ? RESULT.approved[action.kind] : RESULT.rejected}</p>
      )}
      {error && <p className="note note-error" role="alert">{error}</p>}
    </section>
  )
}
