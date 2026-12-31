'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient'

// ---------- date helpers (visitor's own local day) ----------
function localDateString(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
function monthStartString(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
function daysInMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
}
function displayName(user) {
  const meta = user?.user_metadata?.full_name || user?.user_metadata?.name
  if (meta && String(meta).trim()) return String(meta).trim()
  if (!user?.email) return 'Member'
  const name = user.email.split('@')[0].split('+')[0]
    .replace(/[._-]+/g, ' ').replace(/\d+$/g, '').trim()
  return name ? name.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Member'
}
function prettyPostDate(postDate, today) {
  if (postDate === today) return 'Today'
  const d = new Date(`${postDate}T12:00:00`)
  const yesterday = new Date(`${today}T12:00:00`)
  yesterday.setDate(yesterday.getDate() - 1)
  if (localDateString(yesterday) === postDate) return 'Yesterday'
  return d.toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  })
}
function isMissingSetup(err) {
  if (!err) return false
  const msg = `${err.code || ''} ${err.message || ''}`.toLowerCase()
  return (
    msg.includes('42p01') ||
    msg.includes('pgrst205') ||
    msg.includes('pgrst204') ||
    msg.includes('relation') ||
    msg.includes('schema cache') ||
    msg.includes('bucket not found')
  )
}

export default function Home() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const [signInEmail, setSignInEmail] = useState('')
  const [signInPassword, setSignInPassword] = useState('')
  const [signUpEmail, setSignUpEmail] = useState('')
  const [signUpPassword, setSignUpPassword] = useState('')

  // inside-the-app state
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [insideLoading, setInsideLoading] = useState(true)
  const [goal, setGoal] = useState(null)
  const [goalDraft, setGoalDraft] = useState('')
  const [editingGoal, setEditingGoal] = useState(false)
  const [showLateGoalForm, setShowLateGoalForm] = useState(false)
  const [posts, setPosts] = useState([])
  const [cheers, setCheers] = useState([])
  const [comments, setComments] = useState([])
  const [myMonthDates, setMyMonthDates] = useState([])
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [note, setNote] = useState('')
  const [commentDrafts, setCommentDrafts] = useState({})
  const [replyTo, setReplyTo] = useState({}) // postId -> parent comment id
  const [nameDraft, setNameDraft] = useState('')
  const [editingName, setEditingName] = useState(false)

  const today = localDateString()
  const now = new Date()
  const dayOfMonth = now.getDate()
  const totalDays = daysInMonth(now)
  const daysLeft = totalDays - dayOfMonth
  const monthName = now.toLocaleString(undefined, { month: 'long' })
  const nextMonthName = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    .toLocaleString(undefined, { month: 'long' })
  const myPostToday = posts.find(
    (p) => p.user_id === session?.user?.id && p.post_date === today)
  // First name the user chose for their posts, if they've set one.
  const savedName = String(
    session?.user?.user_metadata?.full_name ||
    session?.user?.user_metadata?.name || '').trim()
  // Own older posts/comments were stored with the username (e.g.
  // "Ascherl68"); once a name is set, show that name for them instead.
  const authorLabel = (item) =>
    item.user_id === session?.user?.id && savedName
      ? savedName
      : item.author_name || 'Member'

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      setLoading(false)
    })
    return () => { mounted = false; subscription.unsubscribe() }
  }, [])

  const loadInside = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
    const thisMonth = monthStartString().slice(0, 7) // YYYY-MM
    const [goalRes, postsRes, mineRes] = await Promise.all([
      // Fetch recent goals and match this month in code, so the goal is
      // found however the month value comes back (date or timestamp).
      supabase.from('goals').select('*').eq('user_id', uid)
        .order('month', { ascending: false }).limit(24),
      // Whole feed, newest first — not just today.
      supabase.from('posts').select('*')
        .order('post_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
      supabase.from('posts').select('post_date').eq('user_id', uid)
        .gte('post_date', monthStartString()).lte('post_date', today),
    ])
    const firstErr = goalRes.error || postsRes.error || mineRes.error
    if (firstErr && isMissingSetup(firstErr)) {
      setSetupNeeded(true); setInsideLoading(false); return
    }
    setSetupNeeded(false)
    // One failed query shouldn't blank the rest of the page.
    if (goalRes.error) setError(`Couldn't load your goal: ${goalRes.error.message}`)
    else {
      const mine = (goalRes.data || [])
        .find((g) => String(g.month).slice(0, 7) === thisMonth)
      setGoal(mine || null)
    }
    if (postsRes.error) setError(`Couldn't load the feed: ${postsRes.error.message}`)
    const allPosts = postsRes.data || []
    setPosts(allPosts)
    if (!mineRes.error) {
      setMyMonthDates((mineRes.data || []).map((r) => r.post_date))
    }
    setInsideLoading(false)

    if (allPosts.length) {
      const ids = allPosts.map((p) => p.id)
      const [cheersRes, commentsRes] = await Promise.all([
        supabase.from('cheers').select('*').in('post_id', ids),
        supabase.from('comments').select('*').in('post_id', ids).order('created_at', { ascending: true }),
      ])
      if (!cheersRes.error) setCheers(cheersRes.data || [])
      if (!commentsRes.error) setComments(commentsRes.data || [])
    } else {
      setCheers([]); setComments([])
    }
  }, [session, today])

  useEffect(() => { loadInside() }, [loadInside])

  // ---------- auth ----------
  async function handleSignIn(e) {
    e.preventDefault(); setError(''); setSuccess(''); setBusy(true)
    const { error: err } = await supabase.auth.signInWithPassword({
      email: signInEmail.trim(), password: signInPassword,
    })
    setBusy(false)
    if (err) setError(err.message)
  }
  async function handleSignUp(e) {
    e.preventDefault(); setError(''); setSuccess(''); setBusy(true)
    const { data, error: err } = await supabase.auth.signUp({
      email: signUpEmail.trim(), password: signUpPassword,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    setSuccess(data.session
      ? 'Your account is ready — you are signed in.'
      : 'Account created. Check your email to confirm it, then come back and sign in.')
    setSignUpPassword('')
  }
  async function handleSignOut() {
    setBusy(true)
    const { error: err } = await supabase.auth.signOut()
    setBusy(false)
    if (err) setError(err.message)
  }
  async function saveName(e) {
    e.preventDefault()
    const name = nameDraft.trim()
    if (!name) return
    setBusy(true); setError(''); setSuccess('')
    const { data, error: err } = await supabase.auth.updateUser({
      data: { full_name: name },
    })
    if (err) {
      setBusy(false)
      setError(`Your name didn't save: ${err.message}`)
      return
    }
    if (data?.user) {
      setSession((prev) => (prev ? { ...prev, user: data.user } : prev))
    }
    // Best effort: put the new name on your older posts too, so other
    // people see it there as well. The name is saved either way.
    await supabase.from('posts').update({ author_name: name })
      .eq('user_id', session.user.id)
    setPosts((prev) => prev.map((p) =>
      p.user_id === session.user.id ? { ...p, author_name: name } : p))
    setBusy(false)
    setEditingName(false); setNameDraft('')
    setSuccess('Name saved.')
  }

  // ---------- goal ----------
  async function saveGoal(e) {
    e.preventDefault()
    const title = goalDraft.trim()
    if (!title) return
    setBusy(true); setError(''); setSuccess('')
    // Save, then show the returned row right away so the goal is visible
    // without relying on a reload. If a row for this month already
    // exists (unique user_id+month), update it instead of erroring.
    let { data, error: err } = goal?.id
      ? await supabase.from('goals').update({ title })
          .eq('id', goal.id).select().single()
      : await supabase.from('goals')
          .insert({ user_id: session.user.id, month: monthStartString(), title })
          .select().single()
    if (err?.code === '23505') {
      ;({ data, error: err } = await supabase.from('goals')
        .update({ title })
        .eq('user_id', session.user.id)
        .eq('month', monthStartString())
        .select().single())
    }
    setBusy(false)
    if (err) {
      if (isMissingSetup(err)) setSetupNeeded(true)
      else setError(`Your goal didn't save: ${err.message}`)
      return
    }
    setGoal(data)
    setEditingGoal(false); setShowLateGoalForm(false); setGoalDraft('')
    setSuccess('Goal saved.')
  }

  // ---------- today's post ----------
  function pickPhoto(e) {
    const file = e.target.files?.[0]
    setPhotoFile(file || null)
    setPhotoPreview(file ? URL.createObjectURL(file) : '')
  }
  async function submitPost(e) {
    e.preventDefault()
    if (!photoFile) { setError('Pick today’s photo first.'); return }
    setBusy(true); setError(''); setSuccess('')
    const uid = session.user.id
    const ext = (photoFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
    const path = `${uid}/${today}-${Date.now()}.${ext}`
    const up = await supabase.storage.from('photos').upload(path, photoFile, {
      cacheControl: '3600', upsert: false, contentType: photoFile.type || undefined,
    })
    if (up.error) {
      setBusy(false)
      if (isMissingSetup(up.error)) setSetupNeeded(true)
      else setError(`Photo upload failed: ${up.error.message}`)
      return
    }
    const { data: pub } = supabase.storage.from('photos').getPublicUrl(path)
    const { error: err } = await supabase.from('posts').insert({
      user_id: uid,
      post_date: today,
      photo_url: pub.publicUrl,
      photo_path: path,
      note: note.trim(),
      author_name: displayName(session.user),
      goal_title: goal?.title || '',
    })
    setBusy(false)
    if (err) {
      if (isMissingSetup(err)) setSetupNeeded(true)
      else if (err.code === '23505') setError('You already posted today — one photo a day. See you tomorrow.')
      else setError(err.message)
      return
    }
    setPhotoFile(null); setPhotoPreview(''); setNote('')
    setSuccess('Posted. That’s today’s rep.')
    loadInside()
  }

  // ---------- cheers + comments ----------
  async function toggleCheer(post) {
    const uid = session.user.id
    const mine = cheers.some((c) => c.post_id === post.id && c.user_id === uid)
    // optimistic
    setCheers((prev) => mine
      ? prev.filter((c) => !(c.post_id === post.id && c.user_id === uid))
      : [...prev, { post_id: post.id, user_id: uid }])
    const { error: err } = mine
      ? await supabase.from('cheers').delete().eq('post_id', post.id).eq('user_id', uid)
      : await supabase.from('cheers').insert({ post_id: post.id, user_id: uid })
    if (err) { setError(err.message); loadInside() }
  }
  async function submitComment(post) {
    const body = (commentDrafts[post.id] || '').trim()
    if (!body) return
    const { error: err } = await supabase.from('comments').insert({
      post_id: post.id,
      user_id: session.user.id,
      parent_id: replyTo[post.id] || null,
      author_name: displayName(session.user),
      body,
    })
    if (err) { setError(err.message); return }
    setCommentDrafts((d) => ({ ...d, [post.id]: '' }))
    setReplyTo((r) => ({ ...r, [post.id]: null }))
    loadInside()
  }

  const repDots = useMemo(() => {
    const posted = new Set(myMonthDates.map((d) => Number(d.slice(8, 10))))
    return Array.from({ length: totalDays }, (_, i) => {
      const day = i + 1
      const cls = posted.has(day) ? 'dot posted'
        : day < dayOfMonth ? 'dot missed'
        : day === dayOfMonth ? 'dot today' : 'dot future'
      return <span key={day} className={cls} title={`${monthName} ${day}`} />
    })
  }, [myMonthDates, totalDays, dayOfMonth, monthName])

  function renderComments(post) {
    const list = comments.filter((c) => c.post_id === post.id)
    const top = list.filter((c) => !c.parent_id)
    const replies = (id) => list.filter((c) => c.parent_id === id)
    const row = (c, indent) => (
      <div key={c.id} className={indent ? 'comment reply' : 'comment'}>
        <strong>{authorLabel(c)}</strong> {c.body}{' '}
        <button type="button" className="linkbtn"
          onClick={() => setReplyTo((r) => ({ ...r, [post.id]: c.parent_id || c.id }))}>
          Reply
        </button>
        {replies(c.id).map((r) => row(r, true))}
      </div>
    )
    return top.map((c) => row(c, false))
  }

  return (
    <main className={session ? 'app' : ''}>
      <h1 className="wordmark">One<span className="ember">.</span></h1>
      <p className="tagline">One Goal. One Month.</p>

      {!isSupabaseConfigured ? (
        <div className="message note">
          One isn&rsquo;t connected to its accounts system yet. Once the
          Supabase keys are added in Vercel, sign-in will appear here.
        </div>
      ) : loading ? (
        <div className="message note">Loading&hellip;</div>
      ) : !session ? (
        <>
          {error && <div className="message error">{error}</div>}
          {success && <div className="message success">{success}</div>}
          <form className="card" onSubmit={handleSignIn}>
            <h2>Sign in</h2>
            <label htmlFor="signin-email">Email</label>
            <input id="signin-email" type="email" autoComplete="email" required
              value={signInEmail} onChange={(e) => setSignInEmail(e.target.value)} />
            <label htmlFor="signin-password">Password</label>
            <input id="signin-password" type="password" autoComplete="current-password" required
              value={signInPassword} onChange={(e) => setSignInPassword(e.target.value)} />
            <button type="submit" disabled={busy}>{busy ? 'Working…' : 'Sign in'}</button>
          </form>
          <form className="card" onSubmit={handleSignUp}>
            <h2>Create an account</h2>
            <label htmlFor="signup-email">Email</label>
            <input id="signup-email" type="email" autoComplete="email" required
              value={signUpEmail} onChange={(e) => setSignUpEmail(e.target.value)} />
            <label htmlFor="signup-password">Password</label>
            <input id="signup-password" type="password" autoComplete="new-password" required
              value={signUpPassword} onChange={(e) => setSignUpPassword(e.target.value)} />
            <button type="submit" className="secondary" disabled={busy}>
              {busy ? 'Working…' : 'Sign up'}
            </button>
          </form>
        </>
      ) : (
        <div className="inside">
          <div className="topbar">
            <span>Signed in as <strong>{displayName(session.user)}</strong></span>
            <span>
              {savedName && !editingName && (
                <button type="button" className="secondary small"
                  onClick={() => { setNameDraft(savedName); setEditingName(true) }}>
                  Change name
                </button>
              )}{' '}
              <button type="button" className="secondary small" onClick={handleSignOut} disabled={busy}>
                Sign out
              </button>
            </span>
          </div>

          {(!savedName || editingName) && (
            <section className="card wide">
              <h2>Your name</h2>
              {!savedName && (
                <p className="muted">
                  What name should show on your posts? Your first name is plenty.
                </p>
              )}
              <form onSubmit={saveName}>
                <label htmlFor="your-name">First name</label>
                <input id="your-name" required maxLength={40} autoComplete="given-name"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="First name" />
                <button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save name'}
                </button>
                {editingName && (
                  <button type="button" className="secondary"
                    style={{ marginTop: '.5rem' }}
                    onClick={() => { setEditingName(false); setNameDraft('') }}>
                    Cancel
                  </button>
                )}
              </form>
            </section>
          )}

          {error && <div className="message error wide">{error}</div>}
          {success && <div className="message success wide">{success}</div>}

          {setupNeeded ? (
            <div className="card wide">
              <h2>One more setup step</h2>
              <p className="muted">
                Sign-in works, but One&rsquo;s tables aren&rsquo;t in Supabase yet.
                Open Supabase &rarr; SQL Editor, paste in the whole
                <strong> supabase-setup.sql </strong> file, and click Run.
                Then refresh this page.
              </p>
            </div>
          ) : (
            <>
              <section className="card wide countdown">
                <div className="count-big">{daysLeft === 0 ? 'Last day' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</div>
                <div className="muted">Day {dayOfMonth} of {totalDays} in {monthName}</div>
                <div className="dots">{repDots}</div>
                <div className="muted small-text">Orange = posted · Grey = missed</div>
              </section>

              <section className="card wide">
                <h2>{monthName}&rsquo;s goal</h2>
                {insideLoading ? (
                  <p className="muted">Loading&hellip;</p>
                ) : goal && !editingGoal ? (
                  <>
                    <p className="goal-title">{goal.title}</p>
                    {dayOfMonth === 1 ? (
                      <button type="button" className="secondary"
                        onClick={() => { setGoalDraft(goal.title); setEditingGoal(true) }}>
                        Change goal (1st of the month only)
                      </button>
                    ) : (
                      <p className="muted">One goal all month. A new one starts on the 1st.</p>
                    )}
                  </>
                ) : !goal && dayOfMonth > 7 && !showLateGoalForm ? (
                  <>
                    <p className="muted">
                      No goal set for {monthName}. A new goal starts {nextMonthName} 1.
                    </p>
                    <button type="button" className="secondary"
                      onClick={() => setShowLateGoalForm(true)}>
                      Set one for the rest of {monthName}
                    </button>
                  </>
                ) : (
                  <form onSubmit={saveGoal}>
                    <label htmlFor="goal">What is your one goal this month?</label>
                    <input id="goal" required maxLength={120} value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      placeholder="e.g. A healthy breakfast every day" />
                    <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Set my goal'}</button>
                  </form>
                )}
              </section>

              <section className="card wide">
                <h2>Today</h2>
                {myPostToday ? (
                  <p className="muted">You&rsquo;ve posted today. That&rsquo;s the rep — see you tomorrow.</p>
                ) : (
                  <form onSubmit={submitPost}>
                    <label htmlFor="photo">Today&rsquo;s photo</label>
                    <input id="photo" type="file" accept="image/*" required onChange={pickPhoto} />
                    {photoPreview && <img className="preview" src={photoPreview} alt="Your photo preview" />}
                    <label htmlFor="note">Note</label>
                    <textarea id="note" rows={3} maxLength={500} value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="One quiet line about today…" />
                    <button type="submit" disabled={busy}>{busy ? 'Posting…' : 'Post today'}</button>
                  </form>
                )}
              </section>

              <h2 className="feed-title">Feed</h2>
              {posts.length === 0 ? (
                <p className="muted center">
                  {insideLoading ? 'Loading…' : 'No posts yet. Yours could be first.'}
                </p>
              ) : (
                <div className="feed">
                  {posts.map((post) => {
                    const postCheers = cheers.filter((c) => c.post_id === post.id)
                    const iCheered = postCheers.some((c) => c.user_id === session.user.id)
                    return (
                      <article key={post.id} className="post">
                        <img src={post.photo_url} alt={post.note || 'Today’s photo'} />
                        <div className="post-body">
                          <div className="post-author">{authorLabel(post)}</div>
                          <div className="post-date">{prettyPostDate(post.post_date, today)}</div>
                          {post.goal_title && <div className="post-goal">{post.goal_title}</div>}
                          {post.note && <p className="post-note">{post.note}</p>}
                          <button type="button" className={iCheered ? 'cheer on' : 'cheer'}
                            onClick={() => toggleCheer(post)}>
                            {iCheered ? 'Cheered' : 'Cheers'}{postCheers.length ? ` · ${postCheers.length}` : ''}
                          </button>
                          <div className="comments">{renderComments(post)}</div>
                          {replyTo[post.id] && (
                            <div className="muted small-text">
                              Replying…{' '}
                              <button type="button" className="linkbtn"
                                onClick={() => setReplyTo((r) => ({ ...r, [post.id]: null }))}>
                                cancel
                              </button>
                            </div>
                          )}
                          <div className="comment-form">
                            <input
                              placeholder={replyTo[post.id] ? 'Reply' : 'Comment'}
                              maxLength={500}
                              value={commentDrafts[post.id] || ''}
                              onChange={(e) => setCommentDrafts((d) => ({ ...d, [post.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitComment(post) } }}
                            />
                            <button type="button" className="small" onClick={() => submitComment(post)}>Send</button>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </main>
  )
}
