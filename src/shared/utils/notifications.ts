const NOTIF_KEY = 'drubken:notifications-enabled'

export function isNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function getNotificationsEnabled(): boolean {
  if (!isNotificationsSupported()) return false
  if (Notification.permission !== 'granted') return false
  try {
    return localStorage.getItem(NOTIF_KEY) === '1'
  } catch {
    return false
  }
}

export async function toggleNotifications(): Promise<{ enabled: boolean; denied: boolean }> {
  if (!isNotificationsSupported()) {
    return { enabled: false, denied: false }
  }

  if (getNotificationsEnabled()) {
    try {
      localStorage.setItem(NOTIF_KEY, '0')
    } catch {
      // ignore
    }
    return { enabled: false, denied: false }
  }

  let perm = Notification.permission
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission()
    } catch {
      return { enabled: false, denied: true }
    }
  }

  if (perm === 'granted') {
    try {
      localStorage.setItem(NOTIF_KEY, '1')
    } catch {
      // ignore
    }
    return { enabled: true, denied: false }
  }

  return { enabled: false, denied: true }
}

export function sendBrowserNotification(title: string, body: string, tag?: string): void {
  if (!getNotificationsEnabled()) return
  try {
    const n = new Notification(title, {
      body,
      tag,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // ignore browser notification errors
  }
}
