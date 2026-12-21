import { ref } from 'vue'
import type { UserRecord, UserRoomSummary } from '@/shared/types/party'
import { api, getAuthToken, setAuthToken } from './api'
import { setSavedProfile, upsertRecentRoom } from './session'

const user = ref<UserRecord | null>(null)
const serverRooms = ref<UserRoomSummary[]>([])
const authReady = ref(false)
let initPromise: Promise<void> | null = null

function syncToLocalStorage(u: UserRecord | null, rooms: UserRoomSummary[]) {
  if (u) {
    setSavedProfile({
      name: u.name,
      avatarUrl: u.avatarUrl,
      authProvider: 'account',
      vkId: null,
      sbpPhone: u.sbpPhone,
    })
  }
  for (const r of rooms) {
    upsertRecentRoom({
      code: r.code,
      title: r.title,
      dateTime: r.dateTime,
      location: r.location,
    })
  }
}

async function refreshMe(): Promise<void> {
  if (!getAuthToken()) {
    user.value = null
    serverRooms.value = []
    authReady.value = true
    return
  }
  try {
    const res = await api.getMe()
    user.value = res.user
    serverRooms.value = res.rooms
    syncToLocalStorage(res.user, res.rooms)
  } catch {
    setAuthToken(null)
    user.value = null
    serverRooms.value = []
  } finally {
    authReady.value = true
  }
}

export function initAuth(): Promise<void> {
  if (!initPromise) {
    initPromise = refreshMe()
  }
  return initPromise
}

export function useAuth() {
  async function login(loginName: string, password: string) {
    const res = await api.login({ login: loginName, password })
    setAuthToken(res.token)
    user.value = res.user
    serverRooms.value = res.rooms
    authReady.value = true
    syncToLocalStorage(res.user, res.rooms)
    return res.user
  }

  async function loginWithVk(payload: {
    vkId: string
    name: string
    avatarUrl?: string | null
    sbpPhone?: string
  }) {
    const res = await api.loginVk(payload)
    setAuthToken(res.token)
    user.value = res.user
    serverRooms.value = res.rooms
    authReady.value = true
    setSavedProfile({
      name: res.user.name,
      avatarUrl: res.user.avatarUrl,
      authProvider: 'vk',
      vkId: payload.vkId,
      sbpPhone: res.user.sbpPhone,
    })
    for (const r of res.rooms) {
      upsertRecentRoom({
        code: r.code,
        title: r.title,
        dateTime: r.dateTime,
        location: r.location,
      })
    }
    return res.user
  }

  async function register(payload: {
    login: string
    password: string
    name: string
    avatarUrl?: string | null
    avatarColor?: string
    sbpPhone?: string
  }) {
    const res = await api.register(payload)
    setAuthToken(res.token)
    user.value = res.user
    serverRooms.value = res.rooms
    authReady.value = true
    syncToLocalStorage(res.user, res.rooms)
    return res.user
  }

  async function updateProfile(patch: {
    name?: string
    sbpPhone?: string
    avatarUrl?: string | null
    avatarColor?: string
  }) {
    const res = await api.updateMe(patch)
    user.value = res.user
    syncToLocalStorage(res.user, serverRooms.value)
    return res.user
  }

  async function logout() {
    try {
      await api.logout()
    } catch {
      // ignore
    }
    setAuthToken(null)
    user.value = null
    serverRooms.value = []
  }

  return {
    user,
    serverRooms,
    authReady,
    initAuth,
    refreshMe,
    login,
    loginWithVk,
    register,
    updateProfile,
    logout,
  }
}
