import type {
  AdminColumnMeta,
  AdminTableMeta,
  AuthProvider,
  ItemRecord,
  ItemStatus,
  ItemUnit,
  ParticipantRecord,
  ParticipantStatus,
  PartySnapshot,
  PublicUserProfile,
  RecentCatalogItem,
  SocialActionKind,
  SplitMode,
  StoreId,
  UrlPreviewResponse,
  UserRecord,
  UserRoomSummary,
} from '@/shared/types/party'

const AUTH_TOKEN_KEY = 'drubken:auth-token'

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(AUTH_TOKEN_KEY, token)
  else localStorage.removeItem(AUTH_TOKEN_KEY)
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken()
  const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(init?.headers ?? {}),
    },
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status >= 500 && data === null) {
      const isLocal =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      throw new Error(
        isLocal
          ? 'Сервер API (порт 3001) не запущен — запусти pnpm dev'
          : `Ошибка сервера (${res.status})`,
      )
    }
    throw new Error(
      (data as { error?: string } | null)?.error || `Ошибка запроса (${res.status})`,
    )
  }
  return data as T
}

export interface SlapAdminEvent {
  id: number
  kind: SocialActionKind
  fromParticipantId: string | null
  fromName: string
  targetParticipantId: string
  targetName: string
  cooldownUntil: number
  at: number
}

export interface PendingSlapsResponse {
  totalCount: number
  slapCount: number
  hugCount: number
  byAttacker: Array<{ name: string; slaps: number; hugs: number; count: number }>
  ids: number[]
  cooldownUntil: number
}

export const api = {
  register(payload: {
    login: string
    password: string
    name: string
    avatarUrl?: string | null
    avatarColor?: string
    sbpPhone?: string
  }) {
    return request<{ user: UserRecord; token: string; rooms: UserRoomSummary[] }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  login(payload: { login: string; password: string }) {
    return request<{ user: UserRecord; token: string; rooms: UserRoomSummary[] }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  loginVk(payload: { vkId: string; name: string; avatarUrl?: string | null; sbpPhone?: string }) {
    return request<{ user: UserRecord; token: string; rooms: UserRoomSummary[] }>(
      '/api/auth/vk',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  getMe() {
    return request<{ user: UserRecord; rooms: UserRoomSummary[] }>('/api/auth/me')
  },

  updateMe(patch: {
    name?: string
    sbpPhone?: string
    avatarUrl?: string | null
    avatarColor?: string
  }) {
    return request<{ user: UserRecord }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  },

  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
  },

  getUserProfile(loginOrId: string) {
    return request<{ profile: PublicUserProfile }>(
      `/api/users/${encodeURIComponent(loginOrId)}`,
    )
  },

  adminListTables() {
    return request<{ tables: AdminTableMeta[] }>('/api/admin/tables')
  },

  adminGetTableRows(table: string, opts: { search?: string; limit?: number; offset?: number } = {}) {
    const params = new URLSearchParams()
    if (opts.search?.trim()) params.set('search', opts.search.trim())
    if (opts.limit) params.set('limit', String(opts.limit))
    if (opts.offset) params.set('offset', String(opts.offset))
    const suffix = params.toString() ? `?${params.toString()}` : ''
    return request<{
      table: string
      columns: AdminColumnMeta[]
      total: number
      rows: Record<string, unknown>[]
    }>(`/api/admin/tables/${encodeURIComponent(table)}${suffix}`)
  },

  adminInsertRow(table: string, values: Record<string, unknown>) {
    return request<{ rowid: number }>(`/api/admin/tables/${encodeURIComponent(table)}/rows`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    })
  },

  adminUpdateRow(table: string, rowid: number, values: Record<string, unknown>) {
    return request<{ changes: number }>(
      `/api/admin/tables/${encodeURIComponent(table)}/rows/${rowid}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ values }),
      },
    )
  },

  adminDeleteRow(table: string, rowid: number) {
    return request<{ changes: number }>(
      `/api/admin/tables/${encodeURIComponent(table)}/rows/${rowid}`,
      { method: 'DELETE' },
    )
  },

  adminExecSql(sql: string) {
    return request<{
      mode: 'query' | 'exec'
      columns: string[]
      rows: Record<string, unknown>[]
      changes: number
    }>('/api/admin/sql', {
      method: 'POST',
      body: JSON.stringify({ sql }),
    })
  },

  adminListRooms() {
    return request<{
      rooms: Array<{
        id: string
        code: string
        title: string
        adminParticipantId: string | null
        participants: Array<{ id: string; name: string; login: string | null }>
      }>
    }>('/api/admin/rooms')
  },

  adminSetRoomAdmin(code: string, participantId: string) {
    return request<{ ok: boolean; snapshot: PartySnapshot }>(
      `/api/admin/rooms/${encodeURIComponent(code)}/admin`,
      {
        method: 'PATCH',
        body: JSON.stringify({ participantId }),
      },
    )
  },

  transferAdmin(code: string, targetParticipantId: string) {
    return request<{ ok: boolean; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/admin`,
      {
        method: 'POST',
        body: JSON.stringify({ targetParticipantId }),
      },
    )
  },

  createParty(payload: {
    title: string
    dateTime?: string
    location?: string
    locationNote?: string
    locationLat?: number | null
    locationLng?: number | null
    creatorName: string
    creatorAvatarUrl?: string | null
    creatorAuthProvider?: AuthProvider
    creatorVkId?: string | null
    creatorSbpPhone?: string
  }) {
    return request<{ snapshot: PartySnapshot; participant: ParticipantRecord; token: string }>(
      '/api/parties',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  getParty(code: string) {
    return request<PartySnapshot>(`/api/parties/${encodeURIComponent(code)}`)
  },

  updateParty(
    code: string,
    patch: {
      title?: string
      dateTime?: string
      location?: string
      locationNote?: string
      locationLat?: number | null
      locationLng?: number | null
    },
  ) {
    return request<PartySnapshot>(`/api/parties/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  },

  joinParty(
    code: string,
    payload: {
      claimParticipantId?: string
      name?: string
      avatarUrl?: string | null
      authProvider?: AuthProvider
      vkId?: string | null
      sbpPhone?: string
    },
  ) {
    return request<{ snapshot: PartySnapshot; participant: ParticipantRecord; token: string }>(
      `/api/parties/${encodeURIComponent(code)}/join`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  updateParticipant(
    code: string,
    participantId: string,
    patch: { name?: string; sbpPhone?: string; status?: ParticipantStatus; eta?: string },
  ) {
    return request<{ participant: ParticipantRecord; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/participants/${encodeURIComponent(participantId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    )
  },

  addItem(
    code: string,
    payload: {
      addedBy: string
      store: StoreId
      title: string
      url?: string | null
      imageUrl?: string | null
      price: number
      quantity: number
      unit?: ItemUnit
      splitMode: SplitMode
      splitMemberIds?: string[]
      status?: ItemStatus
      note?: string
    },
  ) {
    return request<{ item: ItemRecord; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/items`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  updateItem(
    code: string,
    itemId: string,
    patch: {
      store?: StoreId
      title?: string
      url?: string | null
      price?: number
      quantity?: number
      unit?: ItemUnit
      splitMode?: SplitMode
      splitMemberIds?: string[]
      status?: ItemStatus
      purchased?: boolean
      paidBy?: string | null
      note?: string
    },
  ) {
    return request<{ item: ItemRecord; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    )
  },

  voteItem(code: string, itemId: string, participantId: string) {
    return request<{ item: ItemRecord; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/items/${encodeURIComponent(itemId)}/vote`,
      {
        method: 'POST',
        body: JSON.stringify({ participantId }),
      },
    )
  },

  deleteItem(code: string, itemId: string) {
    return request<{ ok: boolean; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    )
  },

  toggleSettlement(
    code: string,
    payload: { fromParticipantId: string; toParticipantId: string; paid: boolean },
  ) {
    return request<{ ok: boolean; snapshot: PartySnapshot }>(
      `/api/parties/${encodeURIComponent(code)}/settlements/toggle`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  previewUrl(url: string) {
    return request<UrlPreviewResponse>('/api/preview-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    })
  },

  getRecentCatalog(store?: string, q?: string) {
    const params = new URLSearchParams()
    if (store && store !== 'all') params.set('store', store)
    if (q?.trim()) params.set('q', q.trim())
    const suffix = params.toString() ? `?${params.toString()}` : ''
    return request<{ items: RecentCatalogItem[] }>(`/api/catalog/recent${suffix}`)
  },

  deleteRecentCatalogItem(id: number) {
    return request<{ ok: boolean }>(`/api/catalog/recent/${id}`, { method: 'DELETE' })
  },

  async searchGeocode(q: string, bias?: { lat: number; lng: number } | null) {
    const params = new URLSearchParams({ q })
    if (bias) {
      params.set('lat', String(bias.lat))
      params.set('lng', String(bias.lng))
    }
    try {
      return await request<{
        results: Array<{ label: string; fullName: string; lat: number; lng: number }>
      }>(`/api/geocode/search?${params.toString()}`)
    } catch {
      // Direct browser fallback to Photon (CORS-enabled) if API proxy is unreachable
      const p = new URLSearchParams({ q, limit: '8' })
      if (bias) {
        p.set('lat', bias.lat.toFixed(5))
        p.set('lon', bias.lng.toFixed(5))
      }
      const res = await fetch(`https://photon.komoot.io/api/?${p.toString()}`)
      if (!res.ok) return { results: [] }
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] }
          properties?: Record<string, string>
        }>
      }
      const results = (json.features ?? [])
        .map((f) => {
          const coords = f.geometry?.coordinates
          if (!coords) return null
          const pr = f.properties ?? {}
          const street = [pr.street, pr.housenumber].filter(Boolean).join(', ')
          const primary =
            pr.name && pr.name !== pr.street
              ? [pr.name, street].filter(Boolean).join(', ')
              : street || pr.name || ''
          const city = pr.city || pr.county || pr.state || ''
          const label = [primary, city].filter(Boolean).join(', ')
          if (!label) return null
          return {
            label,
            fullName: [primary, pr.district, city, pr.country].filter(Boolean).join(', '),
            lat: coords[1],
            lng: coords[0],
          }
        })
        .filter((x): x is { label: string; fullName: string; lat: number; lng: number } => Boolean(x))
        .slice(0, 6)
      return { results }
    }
  },

  async reverseGeocode(lat: number, lng: number) {
    try {
      return await request<{ label: string }>(`/api/geocode/reverse?lat=${lat}&lng=${lng}`)
    } catch {
      // Direct browser fallback to Photon reverse if API proxy is unreachable
      const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`)
      if (!res.ok) return { label: '' }
      const json = (await res.json()) as {
        features?: Array<{ properties?: Record<string, string> }>
      }
      const pr = json.features?.[0]?.properties
      if (!pr) return { label: '' }
      const street = [pr.street, pr.housenumber].filter(Boolean).join(', ')
      const primary = street || pr.name || ''
      const city = pr.city || pr.county || pr.state || ''
      return { label: [primary, city].filter(Boolean).join(', ') }
    }
  },

  slapAdmin(
    code: string,
    fromParticipantId?: string,
    targetParticipantId?: string,
    kind: SocialActionKind = 'slap',
  ) {
    return request<{ ok: boolean; cooldownUntil: number; event: SlapAdminEvent }>(
      `/api/parties/${encodeURIComponent(code)}/slap-admin`,
      {
        method: 'POST',
        body: JSON.stringify({ fromParticipantId, targetParticipantId, kind }),
      },
    )
  },

  getPendingSlaps(code: string, participantId: string) {
    return request<PendingSlapsResponse>(
      `/api/parties/${encodeURIComponent(code)}/slaps/pending?participantId=${encodeURIComponent(participantId)}`,
    )
  },

  ackSlaps(code: string, participantId: string, ids?: number[]) {
    return request<{ ok: boolean; count: number }>(
      `/api/parties/${encodeURIComponent(code)}/slaps/ack`,
      {
        method: 'POST',
        body: JSON.stringify({ participantId, ids }),
      },
    )
  },

  subscribeParty(
    code: string,
    onSnapshot: (snapshot: PartySnapshot) => void,
    _onSlap?: (event: SlapAdminEvent) => void,
    onPollTick?: () => void,
  ): () => void {
    let stopped = false
    let inFlight = false
    let lastHash = ''

    const poll = async () => {
      if (stopped || inFlight) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const fresh = await request<PartySnapshot>(`/api/parties/${encodeURIComponent(code)}`)
        const nextHash = JSON.stringify(fresh)
        if (nextHash !== lastHash) {
          lastHash = nextHash
          onSnapshot(fresh)
        }
        onPollTick?.()
      } catch {
        // ignore transient network glitches
      } finally {
        inFlight = false
      }
    }

    const timer = window.setInterval(() => {
      void poll()
    }, 1500)

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void poll()
      }
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  },
}
