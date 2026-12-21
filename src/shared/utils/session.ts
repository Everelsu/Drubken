import type { AuthProvider } from '@/shared/types/party'

export interface RoomSession {
  participantId: string
  token: string
  name: string
  avatarUrl: string | null
  authProvider: AuthProvider
}

export interface SavedProfile {
  name: string
  avatarUrl: string | null
  authProvider: AuthProvider
  vkId: string | null
  sbpPhone: string
}

export interface RecentRoom {
  code: string
  title: string
  dateTime: string
  location: string
  lastVisitedAt: string
}

const ROOM_SESSION_PREFIX = 'drubken:session:'
const PROFILE_KEY = 'drubken:profile'
const RECENT_ROOMS_KEY = 'drubken:recent-rooms'

export function getRoomSession(code: string): RoomSession | null {
  try {
    const raw = localStorage.getItem(ROOM_SESSION_PREFIX + code.toLowerCase())
    return raw ? (JSON.parse(raw) as RoomSession) : null
  } catch {
    return null
  }
}

export function setRoomSession(code: string, session: RoomSession): void {
  localStorage.setItem(ROOM_SESSION_PREFIX + code.toLowerCase(), JSON.stringify(session))
}

export function clearRoomSession(code: string): void {
  localStorage.removeItem(ROOM_SESSION_PREFIX + code.toLowerCase())
}

export function getSavedProfile(): SavedProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    return raw ? (JSON.parse(raw) as SavedProfile) : null
  } catch {
    return null
  }
}

export function setSavedProfile(profile: SavedProfile): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
}

export function getRecentRooms(): RecentRoom[] {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY)
    const parsed = raw ? (JSON.parse(raw) as RecentRoom[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function upsertRecentRoom(room: Omit<RecentRoom, 'lastVisitedAt'>): void {
  const list = getRecentRooms().filter((r) => r.code !== room.code)
  list.unshift({ ...room, lastVisitedAt: new Date().toISOString() })
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(list.slice(0, 12)))
}

export function removeRecentRoom(code: string): void {
  const list = getRecentRooms().filter((r) => r.code !== code)
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(list))
}
