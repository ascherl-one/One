'use client'

import { useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient'

export default function Home() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  const [signInEmail, setSignInEmail] = useState('')
  const [signInPassword, setSignInPassword] = useState('')
  const [signUpEmail, setSignUpEmail] = useState('')
  const [signUpPassword, setSignUpPassword] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let mounted = true

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  async function handleSignIn(e) {
    e.preventDefault()
    setError('')
    setSuccess('')
    setBusy(true)
    const { error: err } = await supabase.auth.signInWithPassword({
      email: signInEmail.trim(),
      password: signInPassword,
    })
    setBusy(false)
    if (err) {
      setError(err.message)
    }
  }

  async function handleSignUp(e) {
    e.preventDefault()
    setError('')
    setSuccess('')
    setBusy(true)
    const { data, error: err } = await supabase.auth.signUp({
      email: signUpEmail.trim(),
      password: signUpPassword,
    })
    setBusy(false)
    if (err) {
      setError(err.message)
      return
    }
    if (data.session) {
      setSuccess('Your account is ready — you are signed in.')
    } else {
      setSuccess(
        'Account created. Check your email to confirm it, then come back and sign in.'
      )
    }
    setSignUpPassword('')
  }

  async function handleSignOut() {
    setError('')
    setSuccess('')
    setBusy(true)
    const { error: err } = await supabase.auth.signOut()
    setBusy(false)
    if (err) setError(err.message)
  }

  return (
    <main>
      <h1 className="wordmark">
        One<span className="ember">.</span>
      </h1>
      <p className="tagline">One Goal. One Month.</p>

      {!isSupabaseConfigured ? (
        <div className="message note">
          One isn&rsquo;t connected to its accounts system yet. Once the
          Supabase keys are added in Vercel, sign-in will appear here.
        </div>
      ) : loading ? (
        <div className="message note">Loading&hellip;</div>
      ) : session ? (
        <div className="card">
          <p className="signed-in-email">
            Signed in as <strong>{session.user.email}</strong>
          </p>
          {error && <div className="message error">{error}</div>}
          <button onClick={handleSignOut} disabled={busy}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      ) : (
        <>
          {error && <div className="message error">{error}</div>}
          {success && <div className="message success">{success}</div>}

          <form className="card" onSubmit={handleSignIn}>
            <h2>Sign in</h2>
            <label htmlFor="signin-email">Email</label>
            <input
              id="signin-email"
              type="email"
              autoComplete="email"
              required
              value={signInEmail}
              onChange={(e) => setSignInEmail(e.target.value)}
            />
            <label htmlFor="signin-password">Password</label>
            <input
              id="signin-password"
              type="password"
              autoComplete="current-password"
              required
              value={signInPassword}
              onChange={(e) => setSignInPassword(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Working…' : 'Sign in'}
            </button>
          </form>

          <form className="card" onSubmit={handleSignUp}>
            <h2>Create an account</h2>
            <label htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              required
              value={signUpEmail}
              onChange={(e) => setSignUpEmail(e.target.value)}
            />
            <label htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              required
              value={signUpPassword}
              onChange={(e) => setSignUpPassword(e.target.value)}
            />
            <button type="submit" className="secondary" disabled={busy}>
              {busy ? 'Working…' : 'Sign up'}
            </button>
          </form>
        </>
      )}
    </main>
  )
}
