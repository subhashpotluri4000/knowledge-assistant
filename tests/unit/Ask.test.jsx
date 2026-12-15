import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Ask from '../../src/screens/Ask.jsx'
import { db } from '../mocks/fakeSupabase'
import { a11yViolations } from '../a11y'

const cite = (over) => ({ n: 1, chunk_id: 1, document_id: 'd1', title: 'Lumora Employee Handbook', page: 3,
  quote: 'Every permanent employee receives 24 days of paid annual leave per calendar year.', ...over })
const answered = (over) => ({ status: 'answered', answer: 'You get 24 days of paid annual leave per year [1].', citations: [cite()], ...over })

async function ask(user, text) {
  await user.clear(screen.getByLabelText('Your question'))
  await user.type(screen.getByLabelText('Your question'), text)
  await user.click(screen.getByRole('button', { name: 'Ask' }))
}

beforeEach(() => { Element.prototype.scrollIntoView = () => {} })

describe('Ask (chat with citations)', () => {
  it('shows the answer with its source document and page, and the passage on request', async () => {
    db.askReply = answered()
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'How many days of annual leave?')
    const turn = await screen.findByRole('article', { name: /Question: How many days of annual leave/ })
    expect(await within(turn).findByText(/24 days of paid annual leave per year/)).toBeInTheDocument()
    expect(within(turn).getByText('Lumora Employee Handbook · page 3', { exact: false })).toBeInTheDocument()
    expect(within(turn).getByText(/Every permanent employee receives 24 days/)).toBeInTheDocument() // passage text is in the page for the details toggle
    expect(db.lastAsk).toEqual({ question: 'How many days of annual leave?' })
    expect(screen.getByText('29 questions left today.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your question')).toHaveValue('') // box is cleared after an answer
  })

  it('says plainly when the answer is not in the documents, with no citations', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'What is the capital of France?')
    expect(await screen.findByText("I couldn't find that in your documents.")).toBeInTheDocument()
    expect(screen.getByText(/Nothing in your uploaded documents answers this/)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows a working state, then removes it', async () => {
    db.askReply = answered()
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'leave days')
    await screen.findByText(/per year/)
    expect(screen.queryByText('Reading your documents…')).not.toBeInTheDocument()
  })

  it('on a failure shows the message, keeps the typed question, and leaves no half-finished entry', async () => {
    db.fail.ask = { status: 424, message: 'The AI key was rejected. The site owner needs to check the key.' }
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'leave days')
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI key was rejected')
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Your question')).toHaveValue('leave days')
    expect(db.calls.ask).toBe(1) // an AI problem is not retried (no double cost)
  })

  it('shows the daily-limit message and does not retry it', async () => {
    db.fail.ask = { status: 429, message: 'Daily limit reached (30 questions per 24 hours). Please try again later.' }
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'one more')
    expect(await screen.findByRole('alert')).toHaveTextContent('Daily limit reached')
    expect(db.calls.ask).toBe(1)
  })

  it('retries once when the server is warming up (546)', async () => {
    db.fail.ask546 = 1
    db.askReply = answered()
    const user = userEvent.setup()
    render(<Ask />)
    await ask(user, 'leave days')
    expect(await screen.findByText(/per year/)).toBeInTheDocument()
    expect(db.calls.ask).toBe(2)
  })

  it('shows earlier questions, oldest first', async () => {
    db.answers = [
      { id: '2', question: 'Second question', answer: 'Two [1].', status: 'answered', citations: [cite({ title: 'IT Policy', page: 5 })], created_at: '2026-12-15T10:00:00Z' },
      { id: '1', question: 'First question', answer: "I couldn't find that in your documents.", status: 'not_found', citations: [], created_at: '2026-12-14T10:00:00Z' },
    ]
    render(<Ask />)
    const turns = await screen.findAllByRole('article')
    expect(turns[0]).toHaveAccessibleName('Question: First question')
    expect(turns[1]).toHaveAccessibleName('Question: Second question')
    expect(within(turns[1]).getByText('IT Policy · page 5', { exact: false })).toBeInTheDocument()
  })

  it('still works when earlier questions cannot be loaded', async () => {
    db.fail.history = true
    render(<Ask />)
    expect(await screen.findByText('Could not load your earlier questions.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled() // nothing typed yet
  })

  it('does not send a single character', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(screen.getByLabelText('Your question'), 'a')
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled()
    expect(db.calls.ask).toBe(0)
  })

  it('has no accessibility problems with an answer showing', async () => {
    db.askReply = answered()
    const user = userEvent.setup()
    const { container } = render(<Ask />)
    await ask(user, 'leave days')
    await screen.findByText(/per year/)
    expect(await a11yViolations(container)).toEqual([])
  })
})
