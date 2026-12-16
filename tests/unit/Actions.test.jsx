import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Actions from '../../src/screens/Actions.jsx'
import { db } from '../mocks/fakeSupabase'
import { a11yViolations } from '../a11y'

const act = (over) => ({ id: 'x1', kind: 'task', title: 'Renew insurance', payload: { body: 'before March' }, status: 'pending', created_at: '2026-12-15T10:00:00Z', decided_at: null, ...over })

describe('Actions tab', () => {
  it('explains the rules and shows empty states', async () => {
    render(<Actions />)
    expect(await screen.findByText(/Nothing happens until you approve/)).toBeInTheDocument()
    expect(screen.getByText('Waiting for approval (0)')).toBeInTheDocument()
    expect(screen.getByText('No activity yet.')).toBeInTheDocument()
  })

  it('lists waiting actions, and approving moves it to saved items and the log', async () => {
    db.actions = [act({ id: 'x1' }), act({ id: 'x2', kind: 'email_draft', title: 'Leave question', payload: { to: 'hr@northwind.example', body: 'Hi' } })]
    db.log = [{ id: 1, action_id: 'x1', event: 'proposed', detail: { kind: 'task', title: 'Renew insurance' }, created_at: '2026-12-15T10:00:00Z' },
      { id: 2, action_id: 'x2', event: 'proposed', detail: { kind: 'email_draft', title: 'Leave question' }, created_at: '2026-12-15T10:01:00Z' }]
    const user = userEvent.setup()
    render(<Actions />)
    expect(await screen.findByText('Waiting for approval (2)')).toBeInTheDocument()
    const card = screen.getByRole('region', { name: /Proposed Task: Renew insurance/ })
    await user.click(within(card).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('Waiting for approval (1)')).toBeInTheDocument()
    expect(screen.getByText('Tasks (1)')).toBeInTheDocument()
    const log = screen.getByRole('table')
    expect(within(log).getAllByText(/Approved|Saved/).length).toBeGreaterThanOrEqual(2)
    expect(db.tasks).toHaveLength(1)
  })

  it('says email drafts are drafts and were not sent', async () => {
    db.drafts = [{ id: 'e1', to_address: 'hr@northwind.example', subject: 'Leave question', body: 'Hi', created_at: '2026-12-15T10:00:00Z' }]
    render(<Actions />)
    expect(await screen.findByText(/to hr@northwind.example · draft, not sent/)).toBeInTheDocument()
  })

  it('shows an error with a retry instead of old or half-loaded data', async () => {
    db.fail.actions = true
    const user = userEvent.setup()
    render(<Actions />)
    expect(await screen.findByRole('alert')).toHaveTextContent('actions are unavailable')
    expect(screen.queryByText(/Waiting for approval/)).not.toBeInTheDocument()
    db.fail.actions = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Waiting for approval (0)')).toBeInTheDocument()
  })

  it('has no accessibility problems with items and a log', async () => {
    db.actions = [act({ id: 'x1' }), act({ id: 'x3', status: 'approved', title: 'Done thing' })]
    db.tasks = [{ id: 't1', title: 'Done thing', details: 'd', status: 'open', created_at: '2026-12-15T10:00:00Z' }]
    db.log = [{ id: 1, action_id: 'x3', event: 'executed', detail: { note: 'Saved.' }, created_at: '2026-12-15T10:00:00Z' }]
    const { container } = render(<Actions />)
    await screen.findByText('Tasks (1)')
    expect(await a11yViolations(container)).toEqual([])
  })
})
