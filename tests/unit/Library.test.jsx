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

const USER = { id: 'user-a', email: 'a@lumora.example' }
const pdf = (name = 'Handbook.pdf', size = 2048) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' })

function doc(over) {
  return { id: crypto.randomUUID(), title: 'Doc', file_path: 'user-a/x.pdf', size_bytes: 9000, page_count: 5,
    status: 'ready', error: null, is_sample: false, created_at: '2026-12-15T10:00:00Z', ...over }
}

describe('Library', () => {
  it('lists documents with the ready/pages/used counter', async () => {
    db.docs = [doc({ title: 'Employee Handbook' }), doc({ title: 'IT Policy' }), doc({ title: 'Scan', status: 'failed', page_count: 2, error: 'No readable text found.' })]
    render(<Library user={USER} />)
    expect(await screen.findByText('Employee Handbook')).toBeInTheDocument()
    expect(screen.getByText('2 ready · 10 pages indexed · 3/15 used')).toBeInTheDocument()
    expect(screen.getByText('No readable text found.')).toBeInTheDocument()
  })

  it('shows the empty state for a new user', async () => {
    render(<Library user={USER} />)
    expect(await screen.findByText('The reel is empty')).toBeInTheDocument()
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
    await screen.findByText('The reel is empty')
    await user.upload(container.querySelector('input[type=file]'), new File(['hi'], 'photo.png', { type: 'image/png' }))
    expect(await screen.findByText('Only PDF files can be uploaded.')).toBeInTheDocument()
    expect(db.docs).toHaveLength(0)
    expect(db.files).toHaveLength(0)
  })

  it('refuses a PDF over 10 MB', async () => {
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('The reel is empty')
    await user.upload(container.querySelector('input[type=file]'), pdf('Huge.pdf', 10 * 1024 * 1024 + 1))
    expect(await screen.findByText('This file is over 10 MB.')).toBeInTheDocument()
    expect(db.docs).toHaveLength(0)
  })

  it('uploads a PDF: saves the file, every page with its number, and marks it ready', async () => {
    fakePages.value = [
      { page_number: 1, content: 'Welcome to Lumora' },
      { page_number: 2, content: 'Working hours' },
      { page_number: 3, content: 'Annual leave is 24 days' },
    ]
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('The reel is empty')
    await user.upload(container.querySelector('input[type=file]'), pdf('Lumora_Employee_Handbook.pdf'))

    const card = (await screen.findByRole('heading', { name: 'Lumora Employee Handbook' })).closest('li')
    expect(within(card).getByText('Ready')).toBeInTheDocument()
    expect(within(card).getByText(/3 pages/)).toBeInTheDocument()

    const saved = db.docs[0]
    expect(saved.status).toBe('ready')
    expect(saved.file_path).toBe(`user-a/${saved.id}.pdf`) // inside the user's own folder
    expect(db.files).toEqual([`user-a/${saved.id}.pdf`])
    expect(db.pages.map((p) => [p.page_number, p.content])).toEqual([
      [1, 'Welcome to Lumora'], [2, 'Working hours'], [3, 'Annual leave is 24 days'],
    ])
    expect(db.pages.every((p) => p.document_id === saved.id)).toBe(true)
  })

  it('marks a scanned PDF as failed with a clear reason and uploads no file', async () => {
    fakePages.value = [{ page_number: 1, content: '' }, { page_number: 2, content: '' }]
    const user = userEvent.setup()
    const { container } = render(<Library user={USER} />)
    await screen.findByText('The reel is empty')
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
    await screen.findByText('The reel is empty')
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
    expect(await screen.findByText('The reel is empty')).toBeInTheDocument()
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
})
