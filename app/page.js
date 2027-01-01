'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
// 'YYYY-MM' -> a Date on the 1st of that month (local noon, DST-safe)
function monthDate(ym) {
  return new Date(`${ym}-01T12:00:00`)
}
function monthLabel(ym) {
  return monthDate(ym).toLocaleString(undefined, { month: 'long' })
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
// Flexible rest days: a weekly rhythm becomes a monthly rep target
// based on the days left in the month, today included. 6 days a week
// on Jan 1 (31 days) = floor(31 * 6 / 7) = 26 reps, 5 floating rests.
function targetDaysFor(daysPerWeek, remainingDays) {
  return Math.max(1, Math.floor((remainingDays * daysPerWeek) / 7))
}
function frequencyLabel(daysPerWeek) {
  if (daysPerWeek >= 7) return 'Every day'
  if (daysPerWeek === 1) return '1 day a week'
  return `${daysPerWeek} days a week`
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
  const [goalDaysDraft, setGoalDaysDraft] = useState(7)
  const [editingGoal, setEditingGoal] = useState(false)
  const [showLateGoalForm, setShowLateGoalForm] = useState(false)
  const [posts, setPosts] = useState([])
  const [cheers, setCheers] = useState([])
  const [comments, setComments] = useState([])
  const [myMonthDates, setMyMonthDates] = useState([])
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [note, setNote] = useState('')
  const [showPostForm, setShowPostForm] = useState(false)
  const [commentDrafts, setCommentDrafts] = useState({})
  const [replyTo, setReplyTo] = useState({}) // postId -> parent comment id
  const [nameDraft, setNameDraft] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [showProfileEdit, setShowProfileEdit] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const profileMenuRef = useRef(null)
  const avatarInputRef = useRef(null)

  // personal page state: view = { userId, month: 'YYYY-MM', nameHint }
  const [view, setView] = useState(null)
  const [personTab, setPersonTab] = useState('now') // now | dock | goals
  const [personLoading, setPersonLoading] = useState(false)
  const [personGoals, setPersonGoals] = useState([])
  const [personPosts, setPersonPosts] = useState([])
  const [dockItems, setDockItems] = useState([])
  const [dockSetupNeeded, setDockSetupNeeded] = useState(false)
  const [showDockForm, setShowDockForm] = useState(false)
  const [dockKind, setDockKind] = useState('idea') // idea | photo | link
  const [dockText, setDockText] = useState('')
  const [dockUrl, setDockUrl] = useState('')
  const [dockPhotoFile, setDockPhotoFile] = useState(null)
  const [dockPhotoPreview, setDockPhotoPreview] = useState('')

  const today = localDateString()
  const now = new Date()
  const dayOfMonth = now.getDate()
  const totalDays = daysInMonth(now)
  const daysLeft = totalDays - dayOfMonth
  const monthName = now.toLocaleString(undefined, { month: 'long' })
  const nextMonthName = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    .toLocaleString(undefined, { month: 'long' })
  const thisMonth = today.slice(0, 7) // YYYY-MM
  const remainingDays = totalDays - dayOfMonth + 1 // today included
  const draftTarget = targetDaysFor(goalDaysDraft, remainingDays)
  // Old goals predate target_days: every day, target = days in month.
  const goalTarget = goal?.target_days ?? totalDays
  const goalFrequency = goal?.days_per_week ?? 7
  const myRepCount = new Set(myMonthDates).size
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
  // Profile photo, saved in auth metadata like the first name.
  const myAvatar = String(
    session?.user?.user_metadata?.avatar_url || '').trim()
  // Own older posts/comments predate profile photos; show the current
  // photo for them, same trick as authorLabel for names.
  const authorAvatar = (item) =>
    item.user_id === session?.user?.id && myAvatar
      ? myAvatar
      : item.author_avatar || ''
  function renderAvatar(name, url, size = 'md') {
    return url ? (
      <img className={`avatar avatar-${size}`} src={url}
        alt={name ? `${name}’s profile photo` : 'Profile photo'} />
    ) : (
      <span className={`avatar avatar-${size} avatar-initial`}
        aria-hidden="true">
        {(name || 'M').charAt(0).toUpperCase()}
      </span>
    )
  }
  // author_avatar is a newer column; until its SQL has been run,
  // writes retry without it instead of failing.
  function isMissingAvatarColumn(err) {
    if (!err) return false
    const msg = `${err.code || ''} ${err.message || ''}`.toLowerCase()
    return msg.includes('author_avatar') &&
      (msg.includes('pgrst204') || msg.includes('42703') ||
        msg.includes('column') || msg.includes('schema cache'))
  }

  // days_per_week / target_days are newer goal columns; until their
  // SQL has been run, goal saves retry with the title only.
  function isMissingGoalColumns(err) {
    if (!err) return false
    const msg = `${err.code || ''} ${err.message || ''}`.toLowerCase()
    return msg.includes('pgrst204') || msg.includes('schema cache') ||
      ((msg.includes('days_per_week') || msg.includes('target_days')) &&
        (msg.includes('42703') || msg.includes('column')))
  }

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

  // Profile dropdown closes on a tap anywhere outside it.
  useEffect(() => {
    if (!showProfileMenu) return
    function onPointerDown(e) {
      if (profileMenuRef.current &&
          !profileMenuRef.current.contains(e.target)) {
        setShowProfileMenu(false)
      }
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') setShowProfileMenu(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [showProfileMenu])

  const loadInside = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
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
  }, [session, today, thisMonth])

  useEffect(() => { loadInside() }, [loadInside])

  // ---------- personal page ----------
  const loadPerson = useCallback(async (userId) => {
    setPersonLoading(true)
    const [goalsRes, postsRes, dockRes] = await Promise.all([
      supabase.from('goals').select('*').eq('user_id', userId)
        .order('month', { ascending: false }).limit(60),
      supabase.from('posts').select('*').eq('user_id', userId)
        .order('post_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(400),
      supabase.from('dock_items').select('*').eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(200),
    ])
    if (!goalsRes.error) setPersonGoals(goalsRes.data || [])
    const theirPosts = postsRes.data || []
    if (!postsRes.error) setPersonPosts(theirPosts)
    // The Dream Dock table is newer than the rest; until its SQL has
    // been run, only the Dock tab says so — nothing else breaks.
    if (dockRes.error) {
      setDockSetupNeeded(isMissingSetup(dockRes.error))
      setDockItems([])
      if (!isMissingSetup(dockRes.error)) {
        setError(`Couldn't load the Dream Dock: ${dockRes.error.message}`)
      }
    } else {
      setDockSetupNeeded(false)
      setDockItems(dockRes.data || [])
    }
    setPersonLoading(false)

    // Cheers/comments for their posts (some may be older than the feed).
    if (theirPosts.length) {
      const ids = theirPosts.map((p) => p.id)
      const [cheersRes, commentsRes] = await Promise.all([
        supabase.from('cheers').select('*').in('post_id', ids),
        supabase.from('comments').select('*').in('post_id', ids).order('created_at', { ascending: true }),
      ])
      if (!cheersRes.error) {
        setCheers((prev) => {
          const seen = new Set(prev.map((c) => `${c.post_id}:${c.user_id}`))
          return [...prev, ...(cheersRes.data || [])
            .filter((c) => !seen.has(`${c.post_id}:${c.user_id}`))]
        })
      }
      if (!commentsRes.error) {
        setComments((prev) => {
          const seen = new Set(prev.map((c) => c.id))
          return [...prev, ...(commentsRes.data || []).filter((c) => !seen.has(c.id))]
        })
      }
    }
  }, [])

  function openPerson(userId, month, nameHint) {
    setError(''); setSuccess('')
    setPersonTab('now')
    setShowDockForm(false)
    setShowProfileEdit(false)
    setShowProfileMenu(false)
    setView({ userId, month: month || thisMonth, nameHint: nameHint || '' })
    loadPerson(userId)
    if (typeof window !== 'undefined') window.scrollTo(0, 0)
  }
  function closePerson() {
    setView(null)
    setShowPostForm(false)
    setShowProfileEdit(false)
    loadInside()
  }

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
    setPersonPosts((prev) => prev.map((p) =>
      p.user_id === session.user.id ? { ...p, author_name: name } : p))
    setBusy(false)
    setEditingName(false); setNameDraft(name)
    setSuccess('Name saved.')
  }
  async function pickAvatar(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setError(''); setSuccess('')
    const photo = await uploadPhoto(file, 'avatar')
    if (photo.error) {
      setBusy(false)
      if (isMissingSetup(photo.error)) setSetupNeeded(true)
      else setError(`Profile photo upload failed: ${photo.error.message}`)
      return
    }
    const { data, error: err } = await supabase.auth.updateUser({
      data: { avatar_url: photo.photo_url },
    })
    if (err) {
      setBusy(false)
      setError(`Your profile photo didn't save: ${err.message}`)
      return
    }
    if (data?.user) {
      setSession((prev) => (prev ? { ...prev, user: data.user } : prev))
    }
    // Best effort: put the new photo on your older posts too, so other
    // people see it there. Ignored until the author_avatar column exists.
    await supabase.from('posts').update({ author_avatar: photo.photo_url })
      .eq('user_id', session.user.id)
    setPosts((prev) => prev.map((p) =>
      p.user_id === session.user.id
        ? { ...p, author_avatar: photo.photo_url } : p))
    setPersonPosts((prev) => prev.map((p) =>
      p.user_id === session.user.id
        ? { ...p, author_avatar: photo.photo_url } : p))
    setComments((prev) => prev.map((c) =>
      c.user_id === session.user.id
        ? { ...c, author_avatar: photo.photo_url } : c))
    setBusy(false)
    setSuccess('Profile photo saved.')
  }

  // ---------- goal ----------
  async function saveGoal(e) {
    e.preventDefault()
    const title = goalDraft.trim()
    if (!title) return
    setBusy(true); setError(''); setSuccess('')
    const days_per_week = goalDaysDraft
    const target_days = targetDaysFor(days_per_week, remainingDays)
    // Save, then show the returned row right away so the goal is visible
    // without relying on a reload. If a row for this month already
    // exists (unique user_id+month), update it instead of erroring.
    async function writeGoal(fields) {
      let result = goal?.id
        ? await supabase.from('goals').update(fields)
            .eq('id', goal.id).select().single()
        : await supabase.from('goals')
            .insert({
              user_id: session.user.id, month: monthStartString(), ...fields,
            })
            .select().single()
      if (result.error?.code === '23505') {
        result = await supabase.from('goals')
          .update(fields)
          .eq('user_id', session.user.id)
          .eq('month', monthStartString())
          .select().single()
      }
      return result
    }
    let { data, error: err } = await writeGoal({ title, days_per_week, target_days })
    if (isMissingGoalColumns(err)) {
      // Columns not added yet: save the title alone so goal saving
      // never breaks; the chosen rhythm still shows for this session.
      ;({ data, error: err } = await writeGoal({ title }))
    }
    setBusy(false)
    if (err) {
      if (isMissingSetup(err)) setSetupNeeded(true)
      else setError(`Your goal didn't save: ${err.message}`)
      return
    }
    setGoal({ ...data, days_per_week, target_days })
    setEditingGoal(false); setShowLateGoalForm(false)
    setGoalDraft(''); setGoalDaysDraft(7)
    setSuccess('Goal saved.')
  }

  // ---------- today's post (same-day repost updates) ----------
  function pickPhoto(e) {
    const file = e.target.files?.[0]
    setPhotoFile(file || null)
    setPhotoPreview(file ? URL.createObjectURL(file) : '')
  }
  function openPostForm() {
    // Updating today's post: start from today's note, photo optional.
    setNote(myPostToday?.note || '')
    setPhotoFile(null); setPhotoPreview('')
    setShowPostForm(true)
  }
  async function uploadPhoto(file, prefix) {
    const uid = session.user.id
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
    const path = `${uid}/${prefix}-${Date.now()}.${ext}`
    const up = await supabase.storage.from('photos').upload(path, file, {
      cacheControl: '3600', upsert: false, contentType: file.type || undefined,
    })
    if (up.error) return { error: up.error }
    const { data: pub } = supabase.storage.from('photos').getPublicUrl(path)
    return { photo_url: pub.publicUrl, photo_path: path }
  }
  async function submitPost(e) {
    e.preventDefault()
    if (!photoFile && !myPostToday) { setError('Pick today’s photo first.'); return }
    setBusy(true); setError(''); setSuccess('')
    const uid = session.user.id
    let photo = null
    if (photoFile) {
      photo = await uploadPhoto(photoFile, today)
      if (photo.error) {
        setBusy(false)
        if (isMissingSetup(photo.error)) setSetupNeeded(true)
        else setError(`Photo upload failed: ${photo.error.message}`)
        return
      }
    }
    const fields = {
      note: note.trim(),
      author_name: displayName(session.user),
      author_avatar: myAvatar || '',
      goal_title: goal?.title || myPostToday?.goal_title || '',
      ...(photo ? { photo_url: photo.photo_url, photo_path: photo.photo_path } : {}),
    }
    // One post a day; posting again the same day updates that post.
    const writePost = (f) => (myPostToday
      ? supabase.from('posts').update(f).eq('id', myPostToday.id)
      : supabase.from('posts').insert({
          user_id: uid, post_date: today, ...f,
        }))
    let { error: err } = await writePost(fields)
    if (isMissingAvatarColumn(err)) {
      const { author_avatar, ...withoutAvatar } = fields
      ;({ error: err } = await writePost(withoutAvatar))
      if (!err) Object.assign(fields, withoutAvatar)
      delete fields.author_avatar
    }
    if (err?.code === '23505') {
      // A post for today exists but wasn't loaded; update it in place.
      ;({ error: err } = await supabase.from('posts').update(fields)
        .eq('user_id', uid).eq('post_date', today))
      if (isMissingAvatarColumn(err)) {
        const { author_avatar, ...withoutAvatar } = fields
        ;({ error: err } = await supabase.from('posts').update(withoutAvatar)
          .eq('user_id', uid).eq('post_date', today))
      }
    }
    setBusy(false)
    if (err) {
      if (isMissingSetup(err)) setSetupNeeded(true)
      else setError(err.message)
      return
    }
    setPhotoFile(null); setPhotoPreview(''); setNote('')
    setShowPostForm(false)
    setSuccess(myPostToday ? 'Updated. That’s today’s rep.' : 'Posted. That’s today’s rep.')
    loadInside()
    if (view) loadPerson(view.userId)
  }

  // ---------- Dream Dock ----------
  function pickDockPhoto(e) {
    const file = e.target.files?.[0]
    setDockPhotoFile(file || null)
    setDockPhotoPreview(file ? URL.createObjectURL(file) : '')
  }
  async function submitDockItem(e) {
    e.preventDefault()
    const text = dockText.trim()
    let url = dockUrl.trim()
    if (dockKind === 'idea' && !text && !dockPhotoFile) {
      setError('Write the idea, or pick a photo for it.'); return
    }
    if (dockKind === 'photo' && !dockPhotoFile) {
      setError('Pick a photo for the dock.'); return
    }
    if (dockKind === 'link') {
      if (!url) { setError('Paste the link.'); return }
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`
    }
    setBusy(true); setError(''); setSuccess('')
    let photo = null
    if (dockPhotoFile && dockKind !== 'link') {
      photo = await uploadPhoto(dockPhotoFile, 'dock')
      if (photo.error) {
        setBusy(false)
        setError(`Photo upload failed: ${photo.error.message}`)
        return
      }
    }
    const { data, error: err } = await supabase.from('dock_items').insert({
      user_id: session.user.id,
      kind: dockKind,
      text,
      url: dockKind === 'link' ? url : '',
      photo_url: photo?.photo_url || null,
      photo_path: photo?.photo_path || null,
      author_name: displayName(session.user),
    }).select().single()
    setBusy(false)
    if (err) {
      if (isMissingSetup(err)) setDockSetupNeeded(true)
      else setError(`That didn't save to the dock: ${err.message}`)
      return
    }
    setDockItems((prev) => [data, ...prev])
    setDockText(''); setDockUrl('')
    setDockPhotoFile(null); setDockPhotoPreview('')
    setShowDockForm(false)
    setSuccess('Saved to the dock.')
  }
  async function removeDockItem(item) {
    setBusy(true); setError('')
    const { error: err } = await supabase.from('dock_items')
      .delete().eq('id', item.id)
    setBusy(false)
    if (err) { setError(`Couldn't take that off the dock: ${err.message}`); return }
    setDockItems((prev) => prev.filter((d) => d.id !== item.id))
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
    const comment = {
      post_id: post.id,
      user_id: session.user.id,
      parent_id: replyTo[post.id] || null,
      author_name: displayName(session.user),
      author_avatar: myAvatar || '',
      body,
    }
    let { error: err } = await supabase.from('comments').insert(comment)
    if (isMissingAvatarColumn(err)) {
      const { author_avatar, ...withoutAvatar } = comment
      ;({ error: err } = await supabase.from('comments').insert(withoutAvatar))
    }
    if (err) { setError(err.message); return }
    setCommentDrafts((d) => ({ ...d, [post.id]: '' }))
    setReplyTo((r) => ({ ...r, [post.id]: null }))
    loadInside()
    if (view) loadPerson(view.userId)
  }

  const repDots = useMemo(() => {
    const posted = new Set(myMonthDates.map((d) => Number(d.slice(8, 10))))
    // Blank days allowed before they count as missed: the floating
    // rest days. Every-day goals have an allowance of 0.
    const restAllowance = Math.max(0, totalDays - goalTarget)
    let blankPast = 0
    return Array.from({ length: totalDays }, (_, i) => {
      const day = i + 1
      let cls
      if (posted.has(day)) cls = 'dot posted'
      else if (day === dayOfMonth) cls = 'dot today'
      else if (day > dayOfMonth) cls = 'dot future'
      else {
        blankPast += 1
        cls = blankPast <= restAllowance ? 'dot rest' : 'dot missed'
      }
      return <span key={day} className={cls} title={`${monthName} ${day}`} />
    })
  }, [myMonthDates, totalDays, dayOfMonth, monthName, goalTarget])

  function renderComments(post) {
    const list = comments.filter((c) => c.post_id === post.id)
    const top = list.filter((c) => !c.parent_id)
    const replies = (id) => list.filter((c) => c.parent_id === id)
    const row = (c, indent) => (
      <div key={c.id} className={indent ? 'comment reply' : 'comment'}>
        {renderAvatar(authorLabel(c), authorAvatar(c), 'sm')}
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

  function renderCheerButton(post) {
    const postCheers = cheers.filter((c) => c.post_id === post.id)
    const iCheered = postCheers.some((c) => c.user_id === session.user.id)
    return (
      <button type="button" className={iCheered ? 'cheer on' : 'cheer'}
        onClick={() => toggleCheer(post)}>
        {iCheered ? 'Cheered' : 'Cheers'}{postCheers.length ? ` · ${postCheers.length}` : ''}
      </button>
    )
  }

  function renderCommentBox(post) {
    return (
      <>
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
      </>
    )
  }

  // Add today's photo / update today's post. Used on the home page and
  // on your own personal page.
  function renderTodayPost() {
    if (myPostToday && !showPostForm) {
      return (
        <div className="today-posted-row">
          <p className="muted">You&rsquo;ve posted today. That&rsquo;s the rep.</p>
          <button type="button" className="secondary small" onClick={openPostForm}>
            Update today&rsquo;s post
          </button>
        </div>
      )
    }
    if (!myPostToday && !showPostForm && view) {
      return (
        <button type="button" onClick={openPostForm}>
          Add today&rsquo;s photo
        </button>
      )
    }
    return (
      <form onSubmit={submitPost}>
        <label htmlFor="photo">Today&rsquo;s photo</label>
        {myPostToday && !photoPreview && (
          <img className="preview" src={myPostToday.photo_url} alt="Today’s photo" />
        )}
        <input id="photo" type="file" accept="image/*"
          required={!myPostToday} onChange={pickPhoto} />
        {myPostToday && !photoFile && (
          <p className="muted small-text">
            No new photo picked — today&rsquo;s photo stays as it is.
          </p>
        )}
        {photoPreview && <img className="preview" src={photoPreview} alt="Your photo preview" />}
        <label htmlFor="note">Note</label>
        <textarea id="note" rows={2} maxLength={500} value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="One quiet line about today…" />
        <button type="submit" disabled={busy}>
          {busy ? 'Posting…' : myPostToday ? 'Update today’s post' : 'Post today'}
        </button>
        {showPostForm && (
          <button type="button" className="secondary"
            style={{ marginTop: '.5rem' }}
            onClick={() => { setShowPostForm(false); setPhotoFile(null); setPhotoPreview('') }}>
            Cancel
          </button>
        )}
      </form>
    )
  }

  // ---------- personal page pieces ----------
  function renderPersonPage() {
    const isOwn = view.userId === session.user.id
    const ym = view.month
    const isThisMonth = ym === thisMonth
    const mName = monthLabel(ym)
    const mDays = daysInMonth(monthDate(ym))
    const monthPosts = personPosts
      .filter((p) => String(p.post_date).slice(0, 7) === ym)
    const goalRow = personGoals.find((g) => String(g.month).slice(0, 7) === ym)
    const goalTitle = goalRow?.title ||
      monthPosts.find((p) => p.goal_title)?.goal_title || ''
    const personName = isOwn
      ? displayName(session.user)
      : view.nameHint ||
        (personPosts[0] ? authorLabel(personPosts[0]) : 'Member')
    const personAvatar = isOwn
      ? myAvatar
      : personPosts.find((p) => p.author_avatar)?.author_avatar || ''
    const heroPost = monthPosts[0] || null
    const todayPost = monthPosts.find((p) => p.post_date === today) || null
    // Cheers/comments on the personal page hang on today's post, or the
    // month's most recent post when there is no post today.
    const focusPost = todayPost || heroPost
    const pastPosts = monthPosts.filter((p) => p.post_date < today)
    const postedDays = new Set(
      monthPosts.map((p) => Number(String(p.post_date).slice(8, 10))))
    // Floating rest days for this month, from its goal row. Months
    // with no target keep the old behavior: every blank day missed.
    const personTarget = goalRow?.target_days ?? null
    const personRestAllowance = personTarget
      ? Math.max(0, mDays - personTarget) : 0
    let personBlankPast = 0
    const personDots = Array.from({ length: mDays }, (_, i) => {
      const day = i + 1
      let cls
      if (postedDays.has(day)) cls = 'dot posted'
      else if (isThisMonth && day === dayOfMonth) cls = 'dot today'
      else if (isThisMonth && day > dayOfMonth) cls = 'dot future'
      else {
        personBlankPast += 1
        cls = personBlankPast <= personRestAllowance ? 'dot rest' : 'dot missed'
      }
      return <span key={day} className={cls} title={`${mName} ${day}`} />
    })
    const startLabel = monthDate(ym).toLocaleDateString(undefined, {
      weekday: 'long', month: 'long', day: 'numeric',
      ...(monthDate(ym).getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
    })

    // Goals tab rows: every goal month, plus any month with posts but
    // no goal row (goal title taken from those posts).
    const goalMonths = new Map()
    for (const g of personGoals) {
      goalMonths.set(String(g.month).slice(0, 7), {
        title: g.title,
        targetDays: g.target_days ?? null,
      })
    }
    for (const p of personPosts) {
      const m = String(p.post_date).slice(0, 7)
      if (!goalMonths.has(m)) {
        goalMonths.set(m, { title: p.goal_title || '', targetDays: null })
      }
    }
    const roadSoFar = [...goalMonths.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, info]) => ({
        month: m,
        title: info.title,
        targetDays: info.targetDays,
        repCount: new Set(personPosts
          .filter((p) => String(p.post_date).slice(0, 7) === m)
          .map((p) => p.post_date)).size,
        photoCount: personPosts
          .filter((p) => String(p.post_date).slice(0, 7) === m).length,
        thumb: personPosts
          .find((p) => String(p.post_date).slice(0, 7) === m)?.photo_url || '',
      }))

    return (
      <div className="person">
        <div className="person-topbar">
          <button type="button" className="secondary small" onClick={closePerson}>
            &larr; Back
          </button>
        </div>

        <header className="person-header">
          <div className="person-avatar-wrap">
            {renderAvatar(personName, personAvatar, 'lg')}
            {isOwn && (
              <button type="button" className="pencil-btn"
                title="Edit profile" aria-label="Edit profile"
                aria-expanded={showProfileEdit}
                onClick={() => {
                  setNameDraft(savedName)
                  setShowProfileEdit((open) => !open)
                }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  aria-hidden="true">
                  <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  <path d="m15 5 4 4" />
                </svg>
              </button>
            )}
          </div>
          <div className="person-header-main">
            <div className="day-label">
              {isThisMonth
                ? `Day ${dayOfMonth} of ${mName}`
                : `${mName} ${monthDate(ym).getFullYear()}`}
            </div>
            <div className="person-name">{personName}</div>
            <h2 className="person-goal">
              {goalTitle || `No goal set for ${mName}`}
            </h2>
            <div className="muted">Started {startLabel}</div>
          </div>
          {isOwn && showProfileEdit && (
            <section className="card wide profile-edit-panel">
              <h2>Edit profile</h2>
              <label htmlFor="avatar-photo" className="add-photo-btn">
                {busy ? 'Saving…' : myAvatar ? 'Change photo' : 'Add your photo'}
              </label>
              <input id="avatar-photo" className="visually-hidden"
                type="file" accept="image/*" disabled={busy}
                onChange={pickAvatar} />
              <form onSubmit={saveName} className="profile-edit-name">
                <label htmlFor="profile-name">First name</label>
                <input id="profile-name" required maxLength={40}
                  autoComplete="given-name"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="First name" />
                <button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save name'}
                </button>
              </form>
              <div className="profile-edit-actions">
                <button type="button" className="secondary"
                  onClick={handleSignOut} disabled={busy}>
                  Sign out
                </button>
                <button type="button" className="secondary"
                  onClick={() => setShowProfileEdit(false)}>
                  Close
                </button>
              </div>
            </section>
          )}
        </header>

        <div className="tabs" role="tablist">
          {[
            ['now', 'Now'],
            ['dock', 'The Dream Dock'],
            ['goals', 'Goals'],
          ].map(([key, label]) => (
            <button key={key} type="button" role="tab"
              aria-selected={personTab === key}
              className={personTab === key ? 'tab on' : 'tab'}
              onClick={() => setPersonTab(key)}>
              {label}
            </button>
          ))}
        </div>

        {personLoading ? (
          <p className="muted center">Loading…</p>
        ) : personTab === 'now' ? (
          <>
            {heroPost ? (
              <img className="hero" src={heroPost.photo_url}
                alt={heroPost.note || 'Most recent photo'} />
            ) : (
              <div className="hero hero-empty muted">
                No photo yet {isThisMonth ? 'this month' : `in ${mName}`}.
              </div>
            )}
            {todayPost?.note && (
              <p className="today-note">{todayPost.note}</p>
            )}

            <section className="card wide">
              <h2>The month so far</h2>
              <div className="dots">{personDots}</div>
              <p className="muted small-text">
                {personTarget ? (
                  <>
                    One dot per day of {mName}, orange on the days posted.
                    {' '}{postedDays.size} of {personTarget} reps — rest
                    days float, take them any day. A missed day is just a
                    missed rep.
                  </>
                ) : (
                  <>
                    One dot per day of {mName}, orange on the days posted —
                    a missed day is just a missed rep.
                  </>
                )}
              </p>
              {focusPost && renderCheerButton(focusPost)}
            </section>

            {focusPost && (
              <section className="card wide">
                <h2>Comments</h2>
                {renderCommentBox(focusPost)}
              </section>
            )}

            {isOwn && isThisMonth && (
              <section className="card wide compact today-card">
                <h2>Today</h2>
                {renderTodayPost()}
              </section>
            )}

            <h2 className="feed-title">Day by day</h2>
            {pastPosts.length === 0 ? (
              <p className="muted center">
                {todayPost
                  ? 'Today’s post joins Day by day tomorrow.'
                  : 'No days posted yet.'}
              </p>
            ) : (
              <div className="feed">
                {pastPosts.map((post) => (
                  <article key={post.id} className="post">
                    <div className="post-photo-wrap">
                      <img src={post.photo_url} alt={post.note || 'Daily photo'} />
                      <span className="day-badge">
                        Day {Number(String(post.post_date).slice(8, 10))}
                      </span>
                    </div>
                    <div className="post-body">
                      <div className="post-author">
                        {renderAvatar(authorLabel(post), authorAvatar(post), 'md')}
                        <span>{authorLabel(post)}</span>
                      </div>
                      <div className="post-date">
                        {prettyPostDate(post.post_date, today)}
                      </div>
                      {(post.goal_title || goalTitle) && (
                        <div className="post-goal">{post.goal_title || goalTitle}</div>
                      )}
                      {post.note && <p className="post-note">{post.note}</p>}
                      {renderCheerButton(post)}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        ) : personTab === 'dock' ? (
          <>
            <h2 className="feed-title">The Dream Dock</h2>
            <p className="muted">
              Ideas, pictures, and links {isOwn ? 'you’re' : `${personName} is`} saving
              for later — future goals and what they point toward, all tied
              up in one place until their month comes.
            </p>
            {dockSetupNeeded ? (
              <div className="card wide">
                <p className="muted">
                  The Dream Dock isn&rsquo;t set up yet. It needs one small
                  database step (the <strong>dock_items</strong> table in
                  Supabase) — everything else in One works as usual.
                </p>
              </div>
            ) : (
              <>
                {isOwn && !showDockForm && (
                  <button type="button" onClick={() => setShowDockForm(true)}>
                    + Add to the dock
                  </button>
                )}
                {isOwn && showDockForm && (
                  <form className="card wide" onSubmit={submitDockItem}>
                    <label>What are you saving?</label>
                    <div className="dock-kinds">
                      {[
                        ['idea', 'Idea'],
                        ['photo', 'Photo'],
                        ['link', 'Link'],
                      ].map(([key, label]) => (
                        <button key={key} type="button"
                          className={dockKind === key ? 'tab on' : 'tab'}
                          onClick={() => setDockKind(key)}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <label htmlFor="dock-text">
                      {dockKind === 'idea' ? 'The idea'
                        : dockKind === 'photo' ? 'A line about it (optional)'
                        : 'What is it? (optional)'}
                    </label>
                    <input id="dock-text" maxLength={300} value={dockText}
                      onChange={(e) => setDockText(e.target.value)}
                      placeholder={dockKind === 'idea'
                        ? 'e.g. December: a healthy breakfast every day' : ''} />
                    {dockKind === 'link' && (
                      <>
                        <label htmlFor="dock-url">Link</label>
                        <input id="dock-url" maxLength={1000} value={dockUrl}
                          onChange={(e) => setDockUrl(e.target.value)}
                          placeholder="https://…" />
                      </>
                    )}
                    {dockKind !== 'link' && (
                      <>
                        <label htmlFor="dock-photo">
                          Photo{dockKind === 'idea' ? ' (optional)' : ''}
                        </label>
                        <input id="dock-photo" type="file" accept="image/*"
                          onChange={pickDockPhoto} />
                        {dockPhotoPreview && (
                          <img className="preview" src={dockPhotoPreview}
                            alt="Dock photo preview" />
                        )}
                      </>
                    )}
                    <button type="submit" disabled={busy}>
                      {busy ? 'Saving…' : 'Save to the dock'}
                    </button>
                    <button type="button" className="secondary"
                      style={{ marginTop: '.5rem' }}
                      onClick={() => setShowDockForm(false)}>
                      Cancel
                    </button>
                  </form>
                )}
                {dockItems.length === 0 ? (
                  <p className="muted center" style={{ marginTop: '1.25rem' }}>
                    Nothing tied up here yet.
                    {isOwn && ' When an idea for a future month pops up, tie it up here.'}
                  </p>
                ) : (
                  <div className="feed dock-feed" style={{ marginTop: '1.25rem' }}>
                    {dockItems.map((item) => (
                      <article key={item.id} className="post">
                        {item.photo_url && (
                          <img src={item.photo_url} alt={item.text || 'Dream Dock photo'} />
                        )}
                        <div className="post-body">
                          <span className="dock-badge">
                            {item.kind === 'photo' ? 'Photo'
                              : item.kind === 'link' ? 'Link' : 'Idea'}
                          </span>
                          {item.text && <p className="post-note">{item.text}</p>}
                          {item.url && (
                            <p className="dock-url">
                              <a href={item.url} target="_blank" rel="noreferrer">
                                {item.url}
                              </a>
                            </p>
                          )}
                          {isOwn && (
                            <button type="button" className="linkbtn"
                              disabled={busy}
                              onClick={() => removeDockItem(item)}>
                              Take it off the dock
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <h2 className="feed-title">The road so far</h2>
            <p className="muted">
              Every month, one goal. Tap a month to see it.
            </p>
            {roadSoFar.length === 0 ? (
              <p className="muted center">No goal months yet.</p>
            ) : (
              <div className="goal-list">
                {roadSoFar.map((row) => (
                  <button key={row.month} type="button" className="goal-row"
                    onClick={() => {
                      setView({ ...view, month: row.month })
                      setPersonTab('now')
                      if (typeof window !== 'undefined') window.scrollTo(0, 0)
                    }}>
                    {row.thumb ? (
                      <img className="goal-thumb" src={row.thumb} alt="" />
                    ) : (
                      <span className="goal-thumb goal-thumb-empty">
                        {(personName || 'M').charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="goal-row-main">
                      <span className="goal-row-title">
                        {row.title || `No goal set for ${monthLabel(row.month)}`}
                      </span>
                      <span className="goal-row-badge">
                        {row.month === thisMonth
                          ? 'This month'
                          : `${monthLabel(row.month)} — lived`}
                      </span>
                      <span className="muted small-text">
                        {monthLabel(row.month)} {monthDate(row.month).getFullYear()}
                        {' · started '}
                        {monthDate(row.month).toLocaleDateString(undefined, {
                          month: 'short', day: 'numeric',
                        })}
                        {' · '}
                        {row.targetDays
                          ? `${row.repCount} of ${row.targetDays} reps`
                          : `${row.photoCount} daily photo${row.photoCount === 1 ? '' : 's'}`}
                      </span>
                    </span>
                    <span className="goal-row-arrow">&rarr;</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    )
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
          {/* Top bar is the way into your page from home; on a personal
              page it would just repeat the profile, so it hides there. */}
          {!view && (
          <>
          <div className="topbar">
            <div className="profile-menu-wrap" ref={profileMenuRef}>
              <button type="button" className="profile-btn"
                title="Your profile" aria-label="Your profile"
                aria-haspopup="menu" aria-expanded={showProfileMenu}
                onClick={() => setShowProfileMenu((open) => !open)}>
                {renderAvatar(displayName(session.user), myAvatar, 'top')}
                <span className="profile-btn-text">
                  <span className="profile-btn-name">
                    {displayName(session.user)}
                  </span>
                  <span className="profile-btn-hint">
                    {myAvatar ? 'Your page' : 'Add your photo'}
                  </span>
                </span>
                <span className="profile-btn-chevron" aria-hidden="true">
                  &#9662;
                </span>
              </button>
              {showProfileMenu && (
                <div className="profile-menu" role="menu">
                  <button type="button" role="menuitem"
                    className="profile-menu-item"
                    onClick={() => openPerson(session.user.id, thisMonth)}>
                    Your page
                  </button>
                  <button type="button" role="menuitem"
                    className="profile-menu-item"
                    onClick={() => {
                      setShowProfileMenu(false)
                      setNameDraft(savedName)
                      setEditingName(true)
                    }}>
                    Change name
                  </button>
                  <button type="button" role="menuitem"
                    className="profile-menu-item" disabled={busy}
                    onClick={() => {
                      setShowProfileMenu(false)
                      avatarInputRef.current?.click()
                    }}>
                    Change photo
                  </button>
                  <button type="button" role="menuitem"
                    className="profile-menu-item" disabled={busy}
                    onClick={() => {
                      setShowProfileMenu(false)
                      handleSignOut()
                    }}>
                    Sign out
                  </button>
                </div>
              )}
              <input ref={avatarInputRef} className="visually-hidden"
                type="file" accept="image/*" disabled={busy}
                aria-label="Change profile photo"
                onChange={pickAvatar} />
            </div>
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
          </>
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
          ) : view ? (
            renderPersonPage()
          ) : (
            <>
              <section className="card wide countdown">
                <div className="count-big">{daysLeft === 0 ? 'Last day' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</div>
                <div className="muted">Day {dayOfMonth} of {totalDays} in {monthName}</div>
                <div className="dots">{repDots}</div>
                <div className="muted small-text">
                  {goalTarget < totalDays
                    ? 'Orange = posted · Soft = rest day · Grey = missed'
                    : 'Orange = posted · Grey = missed'}
                </div>
              </section>

              <section className="card wide compact goal-card">
                <h2>{monthName}&rsquo;s goal</h2>
                {insideLoading ? (
                  <p className="muted">Loading&hellip;</p>
                ) : goal && !editingGoal ? (
                  <>
                    <p className="goal-title">{goal.title}</p>
                    <p className="muted">
                      {frequencyLabel(goalFrequency)} · {myRepCount} of {goalTarget} reps
                    </p>
                    {dayOfMonth === 1 ? (
                      <button type="button" className="secondary"
                        onClick={() => {
                          setGoalDraft(goal.title)
                          setGoalDaysDraft(goal.days_per_week ?? 7)
                          setEditingGoal(true)
                        }}>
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
                    <label htmlFor="goal-days">
                      How many days a week do you want to do it?
                    </label>
                    <select id="goal-days" value={goalDaysDraft}
                      onChange={(e) => setGoalDaysDraft(Number(e.target.value))}>
                      <option value={7}>Every day</option>
                      <option value={6}>6 days a week</option>
                      <option value={5}>5 days a week</option>
                      <option value={4}>4 days a week</option>
                      <option value={3}>3 days a week</option>
                      <option value={2}>2 days a week</option>
                      <option value={1}>1 day a week</option>
                    </select>
                    <p className="muted small-text goal-days-help">
                      {goalDaysDraft >= 7
                        ? remainingDays === totalDays
                          ? `That's all ${totalDays} days in ${monthName}.`
                          : `That's all ${remainingDays} days left in ${monthName}.`
                        : remainingDays === totalDays
                          ? `That's ${draftTarget} day${draftTarget === 1 ? '' : 's'} in ${monthName}. Rest days float — take them any day.`
                          : `That's ${draftTarget} day${draftTarget === 1 ? '' : 's'} in the rest of ${monthName}. Rest days float — take them any day.`}
                    </p>
                    <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Set my goal'}</button>
                  </form>
                )}
              </section>

              <section className="card wide compact today-card">
                <h2>Today</h2>
                {renderTodayPost()}
              </section>

              <h2 className="feed-title">Feed</h2>
              {posts.length === 0 ? (
                <p className="muted center">
                  {insideLoading ? 'Loading…' : 'No posts yet. Yours could be first.'}
                </p>
              ) : (
                <div className="feed">
                  {posts.map((post) => (
                    <article key={post.id} className="post">
                      <img className="clickable" src={post.photo_url}
                        alt={post.note || 'Today’s photo'}
                        onClick={() => openPerson(
                          post.user_id,
                          String(post.post_date).slice(0, 7),
                          authorLabel(post))} />
                      <div className="post-body">
                        <button type="button" className="post-author-btn"
                          onClick={() => openPerson(
                            post.user_id,
                            String(post.post_date).slice(0, 7),
                            authorLabel(post))}>
                          {renderAvatar(authorLabel(post), authorAvatar(post), 'md')}
                          <span>{authorLabel(post)}</span>
                        </button>
                        <div className="post-date">{prettyPostDate(post.post_date, today)}</div>
                        {post.goal_title && <div className="post-goal">{post.goal_title}</div>}
                        {post.note && <p className="post-note">{post.note}</p>}
                        {renderCheerButton(post)}
                        {renderCommentBox(post)}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </main>
  )
}
