import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Library from '../../src/screens/Library.jsx'
import { db } from '../mocks/fakeSupabase'
import { a11yViolations } from '../a11y'

// pdf.js needs a real browser, so here we fake what it reads. The real reader is
// tested in pdf.test.js (Node) and in the Playwright tests (real Chrome).
const fakePages = vi.hoisted(() => ({ value: [] }))
vi.mock('../../src/lib/pdf', () => ({
  extractPages: vi.fn(async () => fakePages.value),
}))

const USER = { id: 'user-a', email: 'a@northwind.example' }
const pdf = (name = 'Handbook.pdf', size = 2048) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' })

function doc(over) {
  return { id: crypto.randomUUID(), title: 'Doc', file_path: 'user-a/x.pdf', size_bytes: 9000, page_count: 5,
    status: 'ready', error: null, is_sample: false, created_at: '2026-12-15T10:00:00Z',
    chunk_count: 10, indexed_at: '2026-12-15T10:01:00Z', ...over }
}

describe('Library', () => {
  it('lists documents with the ready/pages/used counter', async () => {
    db.docs = [doc({ title: 'Employee Handbook' }), doc({ title: 'IT Policy' }), doc({ title: 'Scan', status: 'failed', page_count: 2, error: 'No readable text found.' })]
    render(<Library user={USER} />)
    expect(await screen.findByText('Employee Handbook')).toBeInTheDocument()
    expect(screen.getByText('2 ready · 10 pages · 20 passages searchable · 3/15 used')).toBeInTheDocument()
    expect(screen.getByText('No readable text found.')).toBeInTheDocument()
  })

  it('shows the empty state for a new user', async () => {
    render(<Library user={USER} />)
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
  })

  it('recovers after the list fails to load', async () => {
    db.fail.list = true
    db.docs = [doc({ title: 'Employee Handbook' })]
    const user = userEvent.setup()
    render(<Library user={USER} />)
    expect(await screen.findByText(/Couldn't load your documents/)).toBeInTheDocument()
    db.fail.list = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Employee Handbook')).toBeInTheDocument()
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument()
  })

  it('refuses a file that is not a PDF and saves nothing', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), new File(['hi'], 'photo.png', { type: 'image/png' }))
    expect(await screen.findByText('Only PDF files can be uploaded.')).toBeInTheDocument()
    expect(db.docs).toHaveLength(0)
    expect(db.files).toHaveLength(0)
  })

  it('refuses a PDF over 10 MB', async () => {
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Huge.pdf', 10 * 1024 * 1024 + 1))
    expect(await screen.findByText('This file is over 10 MB.')).toBeInTheDocument()
    expect(db.docs).toHaveLength(0)
  })

  it('uploads a PDF: saves the file, every page with its number, and marks it ready', async () => {
    fakePages.value = [
      { page_number: 1, content: 'Welcome to Northwind' },
      { page_number: 2, content: 'Working hours' },
      { page_number: 3, content: 'Annual leave is 24 days' },
    ]
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Northwind_Employee_Handbook.pdf'))

    const card = (await screen.findByRole('heading', { name: 'Northwind Employee Handbook' })).closest('li')
    expect(within(card).getByText('Ready')).toBeInTheDocument()
    expect(within(card).getByText(/3 pages/)).toBeInTheDocument()

    const saved = db.docs[0]
    expect(saved.status).toBe('ready') // set by the indexing function when it finished
    expect(saved.chunk_count).toBe(6)
    expect(within(card).getByText(/6 passages/)).toBeInTheDocument()
    expect(db.calls.index).toBe(4) // pages 1, 2, 3, then "done"
    expect(screen.getByText('1 ready · 3 pages · 6 passages searchable · 1/15 used')).toBeInTheDocument()
    expect(saved.file_path).toBe(`user-a/${saved.id}.pdf`) // inside the user's own folder
    expect(db.files).toEqual([`user-a/${saved.id}.pdf`])
    expect(db.pages.map((p) => [p.page_number, p.content])).toEqual([
      [1, 'Welcome to Northwind'], [2, 'Working hours'], [3, 'Annual leave is 24 days'],
    ])
    expect(db.pages.every((p) => p.document_id === saved.id)).toBe(true)
  })

  it('marks a scanned PDF as failed with a clear reason and uploads no file', async () => {
    fakePages.value = [{ page_number: 1, content: '' }, { page_number: 2, content: '' }]
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Scan.pdf'))
    expect(await screen.findAllByText(/No readable text found/)).not.toHaveLength(0)
    expect(db.docs[0].status).toBe('failed')
    expect(db.files).toHaveLength(0)
  })

  it('never leaves a document stuck on "processing" when the file upload fails', async () => {
    fakePages.value = [{ page_number: 1, content: 'Some real text on page one' }]
    db.fail.upload = true
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Policy.pdf'))
    expect(await screen.findAllByText('Storage is down')).not.toHaveLength(0)
    await waitFor(() => expect(db.docs[0].status).toBe('failed'))
    expect(db.pages).toHaveLength(0)
  })

  it('deletes only after confirmation, removing the row and the file', async () => {
    const d = doc({ title: 'Old Policy' })
    db.docs = [d]
    db.files = [`user-a/${d.id}.pdf`]
    const user = userEvent.setup()
    render(<Library user={USER} />)
    await screen.findByText('Old Policy')

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(db.docs).toHaveLength(1)

    confirm.mockReturnValueOnce(true)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
    expect(db.docs).toHaveLength(0)
    expect(db.files).toHaveLength(0)
    confirm.mockRestore()
  })

  it('has no accessibility problems', async () => {
    db.docs = [doc({ title: 'Employee Handbook' })]
    const { container } = render(<Library user={USER} />)
    await screen.findByText('Employee Handbook')
    expect(await a11yViolations(container)).toEqual([])
  })

  it('retries automatically when the server runs out of compute time (546)', async () => {
    fakePages.value = [{ page_number: 1, content: 'Annual leave is 24 days.' }]
    db.fail.index546 = 2
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Handbook.pdf'))
    const card = (await screen.findByRole('heading', { name: 'Handbook' })).closest('li')
    expect(within(card).getByText('Ready')).toBeInTheDocument()
    expect(db.calls.index).toBe(4) // 2 failures + page 1 + done
  })

  it('keeps the pages when indexing fails and lets you try again', async () => {
    fakePages.value = [{ page_number: 1, content: 'Annual leave is 24 days.' }, { page_number: 2, content: 'More text here.' }]
    db.fail.indexHard = true
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('No documents yet')
    await user.upload(container.querySelector('input[type=file]'), pdf('Policy.pdf'))
    const card = (await screen.findByRole('heading', { name: 'Policy' })).closest('li')
    expect(within(card).getByText('Failed')).toBeInTheDocument()
    expect(within(card).getAllByText(/Indexing failed: database unavailable/).length).toBeGreaterThan(0)
    expect(db.pages).toHaveLength(2) // nothing lost
    expect(db.files).toHaveLength(1)

    db.fail.indexHard = false
    await user.click(within(card).getByRole('button', { name: 'Build search index' }))
    await waitFor(() => expect(within(card).getByText('Ready')).toBeInTheDocument())
    expect(within(card).getByText(/4 passages/)).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Build search index' })).not.toBeInTheDocument()
  })

  it('offers to build the index for documents uploaded before search existed', async () => {
    const old = doc({ title: 'Old Upload', page_count: 1, indexed_at: null, chunk_count: 0 })
    db.docs = [old]
    db.pages = [{ document_id: old.id, page_number: 1, content: 'text' }]
    const user = userEvent.setup()
    render(<Library user={USER} />)
    const card = (await screen.findByRole('heading', { name: 'Old Upload' })).closest('li')
    expect(within(card).getByText('Not searchable yet.')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Build search index' }))
    await waitFor(() => expect(within(card).getByText(/2 passages/)).toBeInTheDocument())
    expect(screen.getByText('1 ready · 1 pages · 2 passages searchable · 1/15 used')).toBeInTheDocument()
  })
})
