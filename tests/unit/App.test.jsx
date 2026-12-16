import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { db } from '../mocks/fakeSupabase'

describe('App', () => {
  it('shows sign-in when nobody is signed in', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Knowledge Assistant' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('signs in, opens the Library, and the tabs change the address', async () => {
    const user = userEvent.setup()
    window.history.replaceState({}, '', '/')
    render(<App />)
    await user.type(await screen.findByLabelText('Email'), 'a@northwind.example')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-9')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Your documents' })).toBeInTheDocument()

    const askTabs = screen.getAllByRole('button', { name: 'Ask' })
    await user.click(askTabs[0])
    expect(screen.getByRole('heading', { name: 'Ask' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/ask')

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  async function signIn(user) {
    await user.type(await screen.findByLabelText('Email'), 'a@northwind.example')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-9')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('heading', { name: 'Your documents' })
  }

  // Regression (found 2026-12-15 while adding ECC-style tests): a failed sign-out
  // request used to leave the person signed in with no message.
  it('still signs out on this device when the server cannot be reached', async () => {
    const user = userEvent.setup()
    render(<App />)
    await signIn(user)
    db.fail.logout = true
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
