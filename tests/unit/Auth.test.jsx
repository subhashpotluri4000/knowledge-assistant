import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Auth from '../../src/screens/Auth.jsx'
import { a11yViolations } from '../a11y'

describe('Sign-in screen', () => {
  it('blocks a short password before calling the server', async () => {
    const user = userEvent.setup()
    render(<Auth />)
    await user.type(screen.getByLabelText('Email'), 'a@b.com')
    await user.type(screen.getByLabelText('Password'), 'short')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    // No auth request is mocked for this case: if one were sent, MSW would fail the test.
    expect(await screen.findByText('Password must be at least 8 characters.')).toBeInTheDocument()
  })

  it('shows a plain message for a wrong password', async () => {
    const user = userEvent.setup()
    render(<Auth />)
    await user.type(screen.getByLabelText('Email'), 'a@b.com')
    await user.type(screen.getByLabelText('Password'), 'wrong-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Wrong email or password.')).toBeInTheDocument()
  })

  it('asks a new user to confirm their email after sign-up', async () => {
    const user = userEvent.setup()
    render(<Auth />)
    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Email'), 'new@b.com')
    await user.type(screen.getByLabelText('Password'), 'long-enough-1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(/Check your inbox/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('has no accessibility problems', async () => {
    const { container } = render(<Auth />)
    expect(await a11yViolations(container)).toEqual([])
  })
})
