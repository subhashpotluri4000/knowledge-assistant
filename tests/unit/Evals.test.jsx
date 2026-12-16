import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Evals from '../../src/screens/Evals.jsx'
import { db } from '../mocks/fakeSupabase'
import { a11yViolations } from '../a11y'
import { SAMPLE_TITLES } from '../../src/evals/cases.js'
import { perfectFor, SAMPLE_DOCS } from '../evalFixtures.js'

beforeEach(() => { db.docs = SAMPLE_DOCS(SAMPLE_TITLES) })

describe('Evals tab', () => {
  it('asks for the sample documents first and does not allow a run without them', async () => {
    db.docs = SAMPLE_DOCS(SAMPLE_TITLES.slice(0, 3))
    render(<Evals />)
    expect(await screen.findByText('Upload the sample documents first.')).toBeInTheDocument()
    expect(screen.getByText('Northwind Office Notice')).toBeInTheDocument()
    expect(screen.queryByText('Northwind Employee Handbook', { selector: 'li' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run 30 questions' })).toBeDisabled()
  })

  it('a document that is still processing does not count as ready', async () => {
    db.docs = SAMPLE_DOCS(SAMPLE_TITLES).map((d, i) => (i === 0 ? { ...d, status: 'processing' } : d))
    render(<Evals />)
    expect(await screen.findByText('Upload the sample documents first.')).toBeInTheDocument()
  })

  it('runs all 30 questions in eval mode, shows score, time and cost, and saves the run', async () => {
    db.askFor = perfectFor
    const user = userEvent.setup()
    const { container } = render(<Evals />)
    await user.click(await screen.findByRole('button', { name: 'Run 30 questions' }))

    expect(await screen.findByText('Saved.', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByTestId('score')).toHaveTextContent(/^30 of 30 passed$/)
    expect(db.evalAsks).toHaveLength(30)
    expect(db.calls.ask).toBe(30)
    expect(screen.getByText('gateway / anthropic/claude-haiku-5.5')).toBeInTheDocument()
    expect(screen.getByText('$0.00750')).toBeInTheDocument() // 30 x $0.00025
    expect(screen.getAllByText('Pass')).toHaveLength(30)
    expect(screen.queryByText('Fail')).not.toBeInTheDocument()

    // saved with the counts and one line per question, and nothing was saved to tasks / drafts / tickets
    expect(db.evalRuns).toHaveLength(1)
    expect(db.evalRuns[0]).toMatchObject({ total: 30, passed: 30, failed: 0, errors: 0, provider: 'gateway' })
    expect(db.evalRuns[0].results).toHaveLength(30)
    expect([db.tasks.length, db.drafts.length, db.tickets.length, db.actions.length]).toEqual([0, 0, 0, 0])
    expect(await a11yViolations(container)).toEqual([])
  }, 30000)

  it('shows which questions failed and why', async () => {
    db.askFor = (q) => (q.startsWith('How many days of paid annual leave') ? { ...perfectFor(q), answer: '12 days [1]' } : perfectFor(q))
    const user = userEvent.setup()
    render(<Evals />)
    await user.click(await screen.findByRole('button', { name: 'Run 30 questions' }))
    expect(await screen.findByText('Saved.', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByTestId('score')).toHaveTextContent(/^29 of 30 passed, 1 failed$/)
    expect(screen.getByText('Fail')).toBeInTheDocument()
    expect(screen.getByText(/Answer is missing: 24/)).toBeInTheDocument()
  }, 30000)

  it('explains a failure with what search found and what the AI replied', async () => {
    const dbg = { retrieved: ['Northwind Employee Handbook p.3', 'Northwind Employee Handbook p.4'], model_text: '{"answerable":false,"answer":""}' }
    db.askFor = (q) => ({ ...perfectFor(q), debug: dbg, ...(q.startsWith('How many days of paid annual leave') ? { answer: '12 days [1]' } : {}) })
    const user = userEvent.setup()
    render(<Evals />)
    await user.click(await screen.findByRole('button', { name: 'Run 30 questions' }))
    expect(await screen.findByText('Saved.', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByText(/Search found: Northwind Employee Handbook p.3; Northwind Employee Handbook p.4/)).toBeInTheDocument()
    expect(screen.getByText(/The AI replied: \{"answerable":false/)).toBeInTheDocument()
    expect(screen.getAllByText(/Search found:/)).toHaveLength(1) // only for the failed question
  }, 30000)

  it('shows the last saved run when the tab opens', async () => {
    db.evalRuns = [{ id: 'r1', created_at: '2026-12-15T10:00:00Z', provider: 'gemini', model: 'gemini-3.5-flash-lite', total: 2, passed: 1, failed: 1, errors: 0, avg_ms: 2500, total_cost_usd: 0,
      results: [{ id: 'A01', group: 'answerable', question: 'Q one?', pass: true, reason: 'Correct', error: false, latency_ms: 2000, cost_usd: 0, citations: [] },
        { id: 'N01', group: 'not_found', question: 'Q two?', pass: false, reason: 'Gave an answer', error: false, latency_ms: 3000, cost_usd: 0, citations: [] }] }]
    render(<Evals />)
    expect(await screen.findByTestId('score')).toHaveTextContent('1 of 2 passed, 1 failed')
    expect(screen.getByText('gemini / gemini-3.5-flash-lite')).toBeInTheDocument()
    expect(screen.getByText('$0 (Google free tier)')).toBeInTheDocument()
  })

  it('says so when the run finishes but cannot be saved', async () => {
    db.askFor = perfectFor; db.fail.evalSave = true
    const user = userEvent.setup()
    render(<Evals />)
    await user.click(await screen.findByRole('button', { name: 'Run 30 questions' }))
    expect(await screen.findByText(/could not be saved/, {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByTestId('score')).toHaveTextContent('30 of 30')
  }, 30000)

  it('shows a clear error if the library cannot be read', async () => {
    db.fail.list = true
    render(<Evals />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
