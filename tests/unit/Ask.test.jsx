import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Ask from '../../src/screens/Ask.jsx'
import { db } from '../mocks/fakeSupabase'
import { a11yViolations } from '../a11y'

const hit = (over) => ({ chunk_id: Math.floor(Math.random() * 1e9), document_id: 'd1', title: 'Lumora Employee Handbook', page_number: 3,
  chunk_index: 0, content: 'Every permanent employee receives 24 days of paid annual leave per calendar year.',
  keyword_rank: 1, semantic_rank: 1, similarity: 0.87, score: 0.03, ...over })

async function search(user, text) {
  await user.clear(screen.getByLabelText('Search your documents'))
  await user.type(screen.getByLabelText('Search your documents'), text)
  await user.click(screen.getByRole('button', { name: 'Search' }))
}

describe('Ask (search preview)', () => {
  it('shows each passage with its document and page', async () => {
    db.searchResults = [hit(), hit({ title: 'Lumora IT and Security Policy', page_number: 2, content: 'Passwords must be at least 14 characters long.', keyword_rank: null, semantic_rank: 2, similarity: 0.41 })]
    const user = userEvent.setup()
    render(<Ask />)
    await search(user, 'how many leave days')
    expect(await screen.findByText(/2 passages for “how many leave days”/)).toBeInTheDocument()
    const items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Lumora Employee Handbook · page 3')
    expect(items[0]).toHaveTextContent('Meaning match 87%')
    expect(items[1]).toHaveTextContent('Keyword rank –')
    expect(db.lastSearch).toEqual({ query: 'how many leave days', k: 8 })
  })

  it('explains what to do when nothing is found', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await search(user, 'anything')
    expect(await screen.findByText(/No passages found/)).toBeInTheDocument()
  })

  it('retries once the server has warmed up (546)', async () => {
    db.fail.search546 = 1
    db.searchResults = [hit()]
    const user = userEvent.setup()
    render(<Ask />)
    await search(user, 'leave')
    expect(await screen.findByText(/1 passages for/)).toBeInTheDocument()
    expect(db.calls.search).toBe(2)
  })

  // ECC ai-regression pattern: an error must not leave stale results on screen.
  it('clears old results when a later search fails', async () => {
    db.searchResults = [hit()]
    const user = userEvent.setup()
    render(<Ask />)
    await search(user, 'leave')
    expect(await screen.findByText(/1 passages for/)).toBeInTheDocument()
    db.fail.searchHard = true
    await search(user, 'passwords')
    expect(await screen.findByRole('alert')).toHaveTextContent('Search is down')
    expect(screen.queryByText(/passages for/)).not.toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('does not search for a single character', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(screen.getByLabelText('Search your documents'), 'a')
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
  })

  it('has no accessibility problems with results showing', async () => {
    db.searchResults = [hit()]
    const user = userEvent.setup()
    const { container } = render(<Ask />)
    await search(user, 'leave')
    await screen.findByText(/1 passages for/)
    expect(await a11yViolations(container)).toEqual([])
  })
})
