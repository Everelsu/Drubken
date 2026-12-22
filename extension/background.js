// Cross-browser MV3 background script (Chrome, Yandex, Edge, Firefox)
// Actively discovers open Drubken tabs so guests & registered users work immediately without tab reload
const ext = globalThis.browser || globalThis.chrome

async function getState() {
  const res = await ext.storage.local.get(['drubkenState'])
  return (
    res.drubkenState || {
      serverUrl: '',
      authToken: '',
      profile: null,
      rooms: [],
      sessions: {},
      activeCode: '',
    }
  )
}

async function saveState(next) {
  await ext.storage.local.set({ drubkenState: next })
  return next
}

function getCandidateBases(serverUrl) {
  const clean = (serverUrl || '').replace(/\/+$/, '')
  const list = []
  if (clean) list.push(clean)

  try {
    const u = new URL(clean)
    if (u.hostname === 'localhost') {
      if (u.port === '5173') {
        list.push('http://127.0.0.1:3001')
        list.push('http://localhost:3001')
      }
      list.push(`${u.protocol}//127.0.0.1${u.port ? ':' + u.port : ''}`)
    } else if (u.hostname === '127.0.0.1') {
      if (u.port === '5173') {
        list.push('http://127.0.0.1:3001')
      }
      list.push(`${u.protocol}//localhost${u.port ? ':' + u.port : ''}`)
    }
  } catch {
    // ignore
  }
  return [...new Set(list)]
}

async function fetchWithTimeout(url, init, timeoutMs = 12000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function smartFetch(serverUrl, path, init) {
  const bases = getCandidateBases(serverUrl)
  const retryStatuses = new Set([408, 429, 502, 503, 504])
  let lastErr = null
  let lastRes = null

  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, attempt * 450))
    }
    for (const base of bases) {
      try {
        const res = await fetchWithTimeout(`${base}${path}`, init, 12000)
        if (!retryStatuses.has(res.status)) {
          return { res, base }
        }
        lastRes = { res, base }
      } catch (err) {
        lastErr = err
      }
    }
  }
  if (lastRes) return lastRes
  throw lastErr || new Error('Нет связи с сервером Drubken')
}

// Executed directly inside an open Drubken tab to pull localStorage (works even for guests & pre-opened tabs!)
function readDrubkenTabState() {
  try {
    const titleLower = (document.title || '').toLowerCase()
    const hasDrubkenKeys =
      Boolean(localStorage.getItem('drubken:profile')) ||
      Boolean(localStorage.getItem('drubken:recent-rooms')) ||
      Boolean(localStorage.getItem('drubken:auth-token')) ||
      Object.keys(localStorage).some((k) => k.startsWith('drubken:session:'))

    if (!titleLower.includes('drubken') && !hasDrubkenKeys) {
      return null
    }

    const authToken = localStorage.getItem('drubken:auth-token') || ''
    const rawProfile = localStorage.getItem('drubken:profile')
    let profile = rawProfile ? JSON.parse(rawProfile) : null

    const rawRooms = localStorage.getItem('drubken:recent-rooms')
    const rooms = rawRooms ? JSON.parse(rawRooms) : []

    const sessions = {}
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('drubken:session:')) {
        const code = key.slice('drubken:session:'.length).toLowerCase()
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || 'null')
          if (parsed) sessions[code] = parsed
        } catch {
          // ignore
        }
      }
    }

    const match = window.location.pathname.match(/^\/p\/([a-z0-9]+)/i)
    const activeCode = match ? match[1].toLowerCase() : ''

    const h1 = document.querySelector('h1')?.textContent?.trim() || ''
    const normalizedRooms = Array.isArray(rooms) ? [...rooms] : []
    if (activeCode) {
      const idx = normalizedRooms.findIndex((r) => r.code === activeCode)
      if (idx === -1) {
        normalizedRooms.unshift({
          code: activeCode,
          title: h1 || activeCode,
          lastVisitedAt: new Date().toISOString(),
        })
      } else if (h1 && !normalizedRooms[idx].title) {
        normalizedRooms[idx].title = h1
      }
    }

    // If user is a guest without drubken:profile, derive guest profile from active or any room session
    if (!profile?.name) {
      const activeSession = (activeCode && sessions[activeCode]) || Object.values(sessions)[0]
      if (activeSession?.name) {
        profile = {
          name: activeSession.name,
          avatarUrl: activeSession.avatarUrl || null,
          authProvider: activeSession.authProvider || 'guest',
          sbpPhone: '',
        }
      }
    }

    return {
      serverUrl: window.location.origin,
      authToken,
      profile,
      rooms: normalizedRooms,
      sessions,
      activeCode,
    }
  } catch {
    return null
  }
}

async function discoverFromOpenTabs() {
  try {
    const tabs = await ext.tabs.query({})
    // Prioritize active tab first, then tabs matching Drubken or /p/
    const sorted = [...tabs].sort((a, b) => {
      const score = (t) => {
        let s = 0
        if (t.active) s += 10
        if ((t.title || '').toLowerCase().includes('drubken')) s += 20
        if ((t.url || '').includes('/p/')) s += 5
        return s
      }
      return score(b) - score(a)
    })

    for (const tab of sorted) {
      if (!tab.id || !tab.url || !/^https?:\/\//i.test(tab.url)) continue
      // Skip store pages to keep discovery instant
      if (/(krasnoeibeloe|bristol|5ka)\./i.test(tab.url)) continue

      try {
        const results = await ext.scripting.executeScript({
          target: { tabId: tab.id },
          func: readDrubkenTabState,
        })
        const payload = results?.[0]?.result
        if (payload && payload.serverUrl) {
          return await handleSyncFromSite(payload)
        }
      } catch {
        // tab not scriptable (e.g., chrome:// or no permission) — skip
      }
    }
  } catch {
    // ignore
  }
  return getState()
}

async function handleSyncFromSite(payload) {
  const prev = await getState()
  const mergedSessions = { ...(prev.sessions || {}), ...(payload.sessions || {}) }

  const roomMap = new Map()
  for (const r of prev.rooms || []) {
    if (r?.code) roomMap.set(r.code, r)
  }
  for (const r of payload.rooms || []) {
    if (r?.code) roomMap.set(r.code, { ...(roomMap.get(r.code) || {}), ...r })
  }
  const rooms = Array.from(roomMap.values()).sort((a, b) =>
    String(b.lastVisitedAt || '').localeCompare(String(a.lastVisitedAt || '')),
  )

  const activeCode =
    payload.activeCode ||
    (prev.activeCode && roomMap.has(prev.activeCode) ? prev.activeCode : rooms[0]?.code || '')

  // Derive guest profile from sessions if profile is still missing
  let profile = payload.profile || prev.profile || null
  if (!profile?.name) {
    const sess = (activeCode && mergedSessions[activeCode]) || Object.values(mergedSessions)[0]
    if (sess?.name) {
      profile = {
        name: sess.name,
        avatarUrl: sess.avatarUrl || null,
        authProvider: sess.authProvider || 'guest',
        sbpPhone: '',
      }
    }
  }

  return saveState({
    serverUrl: payload.serverUrl || prev.serverUrl || '',
    authToken: payload.authToken || prev.authToken || '',
    profile,
    rooms,
    sessions: mergedSessions,
    activeCode,
  })
}

async function handleAddManualRoom({ serverUrl, code, name }) {
  const prev = await getState()
  const cleanCode = code.toLowerCase()
  const profile = name
    ? {
        ...(prev.profile || {
          avatarUrl: null,
          authProvider: 'guest',
          sbpPhone: '',
        }),
        name,
      }
    : prev.profile

  let partyTitle = cleanCode
  try {
    const { res } = await smartFetch(serverUrl, `/api/parties/${encodeURIComponent(cleanCode)}`)
    if (res.ok) {
      const data = await res.json()
      if (data?.party?.title) partyTitle = data.party.title
    }
  } catch {
    // keep code as title if offline
  }

  const rooms = [
    {
      code: cleanCode,
      title: partyTitle,
      lastVisitedAt: new Date().toISOString(),
    },
    ...(prev.rooms || []).filter((r) => r.code !== cleanCode),
  ]

  return saveState({
    ...prev,
    serverUrl,
    profile,
    rooms,
    activeCode: cleanCode,
  })
}

async function handleAddItem(item) {
  let state = await getState()
  // Always refresh from open Drubken tabs if not connected yet
  if (!state.serverUrl || !state.activeCode || !state.profile?.name) {
    state = await discoverFromOpenTabs()
  }

  const code = item.roomCode || state.activeCode
  if (!state.serverUrl || !code) {
    return {
      ok: false,
      error: 'Сначала открой свою комнату Drubken во вкладке или вставь ссылку в попапе',
    }
  }

  let session = state.sessions?.[code] || null

  // If user hasn't joined this room yet, auto-join using their synced account token
  if (!session?.participantId) {
    if (!state.authToken) {
      return {
        ok: false,
        error: 'Войди в аккаунт на сайте Drubken — расширение подхватит его само',
      }
    }

    let joinRes
    try {
      const result = await smartFetch(state.serverUrl, `/api/parties/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.authToken}`,
        },
        body: JSON.stringify({}),
      })
      joinRes = result.res
    } catch {
      return {
        ok: false,
        error: 'Нет связи с сервером Drubken — проверь, что он запущен',
      }
    }

    const joinData = await joinRes.json().catch(() => ({}))
    if (!joinRes.ok) {
      return { ok: false, error: joinData.error || `Войди в аккаунт Drubken (${joinRes.status})` }
    }

    session = {
      participantId: joinData.participant.id,
      token: joinData.token,
      name: joinData.participant.name,
      avatarUrl: joinData.participant.avatarUrl,
      authProvider: joinData.participant.authProvider,
    }
    await saveState({
      ...state,
      sessions: { ...(state.sessions || {}), [code]: session },
    })
  }

  const validUnits = ['шт', 'кг', 'г', 'л', 'мл']
  const unit = validUnits.includes(item.unit) ? item.unit : 'шт'
  const rawQty = Number(item.quantity)
  const quantity =
    Number.isFinite(rawQty) && rawQty > 0
      ? unit === 'кг' || unit === 'л'
        ? Math.max(0.1, Math.round(rawQty * 100) / 100)
        : Math.max(1, Math.round(rawQty))
      : unit === 'г' || unit === 'мл'
        ? 100
        : 1

  let res
  try {
    const result = await smartFetch(state.serverUrl, `/api/parties/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(state.authToken ? { Authorization: `Bearer ${state.authToken}` } : {}),
      },
      body: JSON.stringify({
        addedBy: session.participantId,
        store: item.store,
        title: item.title,
        url: item.url || null,
        imageUrl: item.imageUrl || null,
        price: Number(item.price) || 0,
        quantity,
        unit,
        splitMode: item.splitMode || 'all',
        status: item.status === 'proposed' ? 'proposed' : 'approved',
      }),
    })
    res = result.res
  } catch {
    return {
      ok: false,
      error: 'Нет связи с сервером Drubken (проверь, что сайт запущен)',
    }
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { ok: false, error: data.error || `Ошибка сервера (${res.status})` }
  }

  const activeRoom = (state.rooms || []).find((r) => r.code === code)
  return {
    ok: true,
    item: data.item,
    roomTitle: activeRoom?.title || code,
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const run = async () => {
    switch (message?.type) {
      case 'GET_STATE': {
        const state = await discoverFromOpenTabs()
        return { state }
      }
      case 'GET_ROOM_SNAPSHOT': {
        const state = await getState()
        const code = message.code || state.activeCode
        if (!state.serverUrl || !code) return { snapshot: null }
        try {
          const { res } = await smartFetch(
            state.serverUrl,
            `/api/parties/${encodeURIComponent(code)}`,
          )
          if (!res.ok) return { snapshot: null }
          return { snapshot: await res.json() }
        } catch {
          return { snapshot: null }
        }
      }
      case 'SYNC_FROM_SITE':
        return { ok: true, state: await handleSyncFromSite(message.payload || {}) }
      case 'SET_ACTIVE_ROOM': {
        const prev = await getState()
        const state = await saveState({ ...prev, activeCode: message.code || '' })
        return { ok: true, state }
      }
      case 'ADD_MANUAL_ROOM':
        return { ok: true, state: await handleAddManualRoom(message.payload) }
      case 'ADD_ITEM':
        return await handleAddItem(message.item)
      default:
        return { ok: false }
    }
  }

  run()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err?.message || 'Ошибка расширения' }))
  return true
})
