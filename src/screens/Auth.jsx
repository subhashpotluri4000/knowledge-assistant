import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Auth() {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    if (password.length < 8) return setMsg({ kind: 'error', text: 'Password must be at least 8 characters.' })
    setBusy(true)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) {
          setMsg({ kind: 'ok', text: 'Check your inbox and click the confirmation link, then sign in.' })
          setMode('signin')
        }
      }
    } catch (err) {
      const text = /Invalid login/i.test(err.message) ? 'Wrong email or password.' : err.message
      setMsg({ kind: 'error', text })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <div className="auth-beam" aria-hidden="true" />
      <div className="auth-card">
        <p className="slate">Scene 01 · Sign in</p>
        <h1 className="auth-title">Continuity<span className="dot">.</span></h1>
        <p className="auth-sub">Ask your company documents anything. Every answer shows its source, and nothing happens without your approval.</p>

        <form onSubmit={submit} className="form" noValidate>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </label>
          <label className="field">
            <span>Password</span>
            <input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters" />
          </label>
          {msg && <p className={'note note-' + msg.kind} role="status">{msg.text}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'One moment…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="auth-switch">
          {mode === 'signin' ? 'New here?' : 'Already have an account?'}{' '}
          <button className="link" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMsg(null) }}>
            {mode === 'signin' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
        <p className="fineprint">Demo project. Uses sample documents only. Your files are visible only to you.</p>
      </div>
    </main>
  )
}
