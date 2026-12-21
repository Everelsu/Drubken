// Runs on any Drubken page (localhost, LAN IP, or deployed domain) and syncs account + all rooms automatically
(() => {
  function isDrubkenPage() {
    if (document.title && document.title.toLowerCase().includes('drubken')) return true
    try {
      if (localStorage.getItem('drubken:profile') || localStorage.getItem('drubken:recent-rooms')) {
        return true
      }
    } catch {
      return false
    }
    return false
  }

  if (!isDrubkenPage()) return

  function collectAndSync() {
    try {
      const authToken = localStorage.getItem('drubken:auth-token') || ''
      const rawProfile = localStorage.getItem('drubken:profile')
      const profile = rawProfile ? JSON.parse(rawProfile) : null

      const rawRooms = localStorage.getItem('drubken:recent-rooms')
      const rooms = rawRooms ? JSON.parse(rawRooms) : []

      const sessions = {}
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith('drubken:session:')) {
          const code = key.slice('drubken:session:'.length)
          try {
            sessions[code] = JSON.parse(localStorage.getItem(key) || 'null')
          } catch {
            // ignore
          }
        }
      }

      const match = window.location.pathname.match(/^\/p\/([a-z0-9]+)/i)
      const activeCode = match ? match[1].toLowerCase() : ''

      // Ensure current room is in rooms list even if user opened link directly
      const h1 = document.querySelector('h1')?.textContent?.trim() || ''
      const normalizedRooms = Array.isArray(rooms) ? [...rooms] : []
      if (activeCode && !normalizedRooms.some((r) => r.code === activeCode)) {
        normalizedRooms.unshift({
          code: activeCode,
          title: h1 || activeCode,
          lastVisitedAt: new Date().toISOString(),
        })
      }

      chrome.runtime.sendMessage({
        type: 'SYNC_FROM_SITE',
        payload: {
          serverUrl: window.location.origin,
          authToken,
          profile,
          rooms: normalizedRooms,
          sessions,
          activeCode,
        },
      })
    } catch {
      // ignore
    }
  }

  collectAndSync()
  // Re-sync when user navigates SPA routes or signs in
  setInterval(collectAndSync, 2500)
  window.addEventListener('storage', collectAndSync)
})()
