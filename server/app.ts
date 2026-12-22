import fs from 'node:fs'
import path from 'node:path'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import {
  ackAdminSlaps,
  addItem,
  addOrJoinParticipant,
  adminDeleteRow,
  adminExecSql,
  adminGetTableRows,
  adminInsertRow,
  adminListRoomsWithMembers,
  adminListTables,
  adminUpdateRow,
  claimExistingParticipant,
  createParty,
  deleteItem,
  deleteRecentCatalogItem,
  deleteSessionToken,
  getParticipantSlapCooldown,
  getPartyByCode,
  getPartySlapCooldown,
  getPartySnapshotByCode,
  getPendingAdminSlaps,
  getPublicUserProfile,
  getRecentCatalog,
  getUserBySessionToken,
  getUserRooms,
  loginOrCreateVkUser,
  loginUser,
  recordAdminSlap,
  registerUser,
  setPartyAdmin,
  setPartySlapCooldown,
  toggleItemVote,
  toggleSettlement,
  updateItem,
  updateParticipant,
  updateParty,
  updateUserProfile,
} from './db.js'
import { broadcastParty, broadcastPartyEvent, subscribeParty } from './sse.js'
import { previewProductUrl } from './url-preview.js'
import { reverseAddress, searchAddress } from './geocode.js'
import { buildZipFromDir } from './zip.js'
import type {
  AuthProvider,
  ItemStatus,
  ItemUnit,
  ParticipantStatus,
  SocialActionKind,
  SplitMode,
  StoreId,
} from './types.js'

export const app = new Hono()

app.use('/api/*', cors({ origin: '*' }))

async function readJson<T extends Record<string, unknown>>(c: Context): Promise<Partial<T>> {
  try {
    return (await c.req.json()) as Partial<T>
  } catch {
    return {}
  }
}

async function notifyRoom(code: string) {
  const snapshot = await getPartySnapshotByCode(code)
  if (snapshot) {
    broadcastParty(code, snapshot)
  }
  return snapshot
}

function readBearerToken(c: Context): string | null {
  const header = c.req.header('Authorization') || ''
  if (!header.startsWith('Bearer ')) return null
  return header.slice(7).trim() || null
}

const ADMIN_LOGIN = 'relsev'
const SLAP_COOLDOWN_MS = 60_000

async function requireAdmin(c: Context) {
  const user = await getUserBySessionToken(readBearerToken(c))
  if (!user) return null
  if (user.login.toLowerCase() !== ADMIN_LOGIN) return null
  return user
}

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'drubken',
    db: process.env.TURSO_DATABASE_URL ? 'turso' : 'local-sqlite',
  }),
)

app.post('/api/auth/register', async (c) => {
  const body = await readJson<{
    login: string
    password: string
    name: string
    avatarUrl: string | null
    avatarColor: string
    sbpPhone: string
  }>(c)

  if (!body.login?.trim() || body.login.trim().length < 2) {
    return c.json({ error: 'Логин должен быть минимум 2 символа' }, 400)
  }
  if (!body.password || body.password.length < 4) {
    return c.json({ error: 'Пароль должен быть минимум 4 символа' }, 400)
  }
  if (!body.name?.trim()) {
    return c.json({ error: 'Укажи своё имя' }, 400)
  }

  try {
    const result = await registerUser({
      login: body.login,
      password: body.password,
      name: body.name,
      avatarUrl: body.avatarUrl ?? null,
      avatarColor: body.avatarColor,
      sbpPhone: body.sbpPhone,
    })
    return c.json({ ...result, rooms: [] }, 201)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка регистрации' }, 400)
  }
})

app.post('/api/auth/login', async (c) => {
  const body = await readJson<{ login: string; password: string }>(c)
  if (!body.login?.trim() || !body.password) {
    return c.json({ error: 'Введи логин и пароль' }, 400)
  }
  const result = await loginUser(body.login, body.password)
  if (!result) {
    return c.json({ error: 'Неверный логин или пароль' }, 401)
  }
  const rooms = await getUserRooms(result.user.id)
  return c.json({ ...result, rooms })
})

app.post('/api/auth/vk', async (c) => {
  const body = await readJson<{
    vkId: string
    name: string
    avatarUrl: string | null
    sbpPhone: string
  }>(c)
  if (!body.vkId?.trim()) {
    return c.json({ error: 'Не передан VK ID' }, 400)
  }
  const result = await loginOrCreateVkUser({
    vkId: body.vkId,
    name: body.name || `VK #${body.vkId}`,
    avatarUrl: body.avatarUrl ?? null,
    sbpPhone: body.sbpPhone,
  })
  const rooms = await getUserRooms(result.user.id)
  return c.json({ ...result, rooms })
})

app.get('/api/auth/me', async (c) => {
  const user = await getUserBySessionToken(readBearerToken(c))
  if (!user) return c.json({ error: 'Не авторизован' }, 401)
  const rooms = await getUserRooms(user.id)
  return c.json({ user, rooms })
})

app.patch('/api/auth/me', async (c) => {
  const user = await getUserBySessionToken(readBearerToken(c))
  if (!user) return c.json({ error: 'Не авторизован' }, 401)
  const body = await readJson<{
    name: string
    sbpPhone: string
    avatarUrl: string | null
    avatarColor: string
  }>(c)
  const updated = await updateUserProfile(user.id, body)
  if (!updated) return c.json({ error: 'Пользователь не найден' }, 404)
  return c.json({ user: updated })
})

app.post('/api/auth/logout', async (c) => {
  const token = readBearerToken(c)
  if (token) await deleteSessionToken(token)
  return c.json({ ok: true })
})

app.get('/api/users/:loginOrId', async (c) => {
  const viewer = await getUserBySessionToken(readBearerToken(c))
  const isAdmin = Boolean(viewer && viewer.login.toLowerCase() === ADMIN_LOGIN)
  const profile = await getPublicUserProfile(
    c.req.param('loginOrId'),
    viewer?.id ?? null,
    isAdmin,
  )
  if (!profile) return c.json({ error: 'Пользователь не найден' }, 404)
  return c.json({ profile })
})

app.get('/api/admin/tables', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  return c.json({ tables: await adminListTables() })
})

app.get('/api/admin/tables/:table', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  try {
    const data = await adminGetTableRows(c.req.param('table'), {
      search: c.req.query('search') || '',
      limit: Number(c.req.query('limit')) || 50,
      offset: Number(c.req.query('offset')) || 0,
    })
    return c.json(data)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка чтения таблицы' }, 400)
  }
})

app.post('/api/admin/tables/:table/rows', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  const body = await readJson<{ values: Record<string, unknown> }>(c)
  try {
    const res = await adminInsertRow(c.req.param('table'), body.values ?? {})
    return c.json(res, 201)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка вставки строки' }, 400)
  }
})

app.patch('/api/admin/tables/:table/rows/:rowid', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  const rowid = Number(c.req.param('rowid'))
  if (!Number.isFinite(rowid)) return c.json({ error: 'Неверный rowid' }, 400)
  const body = await readJson<{ values: Record<string, unknown> }>(c)
  try {
    const res = await adminUpdateRow(c.req.param('table'), rowid, body.values ?? {})
    return c.json(res)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка обновления строки' }, 400)
  }
})

app.delete('/api/admin/tables/:table/rows/:rowid', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  const rowid = Number(c.req.param('rowid'))
  if (!Number.isFinite(rowid)) return c.json({ error: 'Неверный rowid' }, 400)
  try {
    const res = await adminDeleteRow(c.req.param('table'), rowid)
    return c.json(res)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка удаления строки' }, 400)
  }
})

app.post('/api/admin/sql', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  const body = await readJson<{ sql: string }>(c)
  try {
    const res = await adminExecSql(body.sql ?? '')
    return c.json(res)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Ошибка SQL' }, 400)
  }
})

app.get('/api/admin/rooms', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  return c.json({ rooms: await adminListRoomsWithMembers() })
})

app.patch('/api/admin/rooms/:code/admin', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Доступ только для @relsev' }, 403)
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)
  const body = await readJson<{ participantId?: string }>(c)
  if (!body.participantId) return c.json({ error: 'Укажи участника' }, 400)
  const ok = await setPartyAdmin(party.id, body.participantId)
  if (!ok) return c.json({ error: 'Участник не найден в этой комнате' }, 404)
  const snapshot = await notifyRoom(code)
  return c.json({ ok: true, snapshot })
})

app.get('/api/extension.zip', (c) => {
  const extDir = path.resolve(process.cwd(), 'extension')
  if (!fs.existsSync(extDir)) {
    return c.json({ error: 'Папка расширения не найдена' }, 404)
  }
  const zipBuf = buildZipFromDir(extDir)
  return new Response(new Uint8Array(zipBuf), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="drubken-extension.zip"',
      'Cache-Control': 'no-cache',
    },
  })
})

app.get('/api/extension.xpi', (c) => {
  const extDir = path.resolve(process.cwd(), 'extension')
  if (!fs.existsSync(extDir)) {
    return c.json({ error: 'Папка расширения не найдена' }, 404)
  }
  const zipBuf = buildZipFromDir(extDir)
  return new Response(new Uint8Array(zipBuf), {
    headers: {
      'Content-Type': 'application/x-xpinstall',
      'Content-Disposition': 'attachment; filename="drubken-extension.xpi"',
      'Cache-Control': 'no-cache',
    },
  })
})

app.get('/api/geocode/search', async (c) => {
  const q = c.req.query('q')?.trim() || ''
  const lat = Number(c.req.query('lat'))
  const lng = Number(c.req.query('lng'))
  const bias = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
  const results = await searchAddress(q, bias)
  return c.json({ results })
})

app.get('/api/geocode/reverse', async (c) => {
  const lat = Number(c.req.query('lat'))
  const lng = Number(c.req.query('lng'))
  const label = await reverseAddress(lat, lng)
  return c.json({ label })
})

app.post('/api/preview-url', async (c) => {
  const body = await readJson<{ url: string }>(c)
  if (!body.url?.trim()) {
    return c.json({ error: 'Нужна ссылка на товар' }, 400)
  }
  const preview = await previewProductUrl(body.url)
  return c.json(preview)
})

app.get('/api/catalog/recent', async (c) => {
  const store = c.req.query('store')
  const q = c.req.query('q')
  return c.json({ items: await getRecentCatalog(store, q) })
})

app.delete('/api/catalog/recent/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id)) return c.json({ error: 'Неверный ID' }, 400)
  await deleteRecentCatalogItem(id)
  return c.json({ ok: true })
})

app.post('/api/parties', async (c) => {
  const authUser = await getUserBySessionToken(readBearerToken(c))
  if (!authUser) {
    return c.json({ error: 'Нужно войти или зарегистрироваться' }, 401)
  }

  const body = await readJson<{
    title: string
    dateTime: string
    location: string
    locationNote: string
    locationLat: number | null
    locationLng: number | null
  }>(c)

  if (!body.title?.trim()) {
    return c.json({ error: 'Укажи название тусыча' }, 400)
  }

  const result = await createParty({
    title: body.title,
    dateTime: body.dateTime,
    location: body.location,
    locationNote: body.locationNote,
    locationLat: body.locationLat ?? null,
    locationLng: body.locationLng ?? null,
    creatorName: authUser.name,
    creatorAvatarUrl: authUser.avatarUrl,
    creatorAvatarColor: authUser.avatarColor,
    creatorAuthProvider: 'account',
    creatorVkId: null,
    creatorUserId: authUser.id,
    creatorSbpPhone: authUser.sbpPhone,
  })

  return c.json(result, 201)
})

app.get('/api/parties/:code', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const snapshot = await getPartySnapshotByCode(code)
  if (!snapshot) {
    return c.json({ error: 'Комната не найдена' }, 404)
  }
  return c.json(snapshot)
})

app.patch('/api/parties/:code', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const body = await readJson<{
    title: string
    dateTime: string
    location: string
    locationNote: string
    locationLat: number | null
    locationLng: number | null
  }>(c)

  const updated = await updateParty(code, body)
  if (!updated) return c.json({ error: 'Комната не найдена' }, 404)

  const snapshot = await notifyRoom(code)
  return c.json(snapshot)
})

app.get('/api/parties/:code/events', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const initial = await getPartySnapshotByCode(code)
  if (!initial) {
    return c.json({ error: 'Комната не найдена' }, 404)
  }

  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: 'snapshot', data: JSON.stringify(initial) })

    const unsubscribe = subscribeParty(code, (msg) => {
      void stream.writeSSE({ event: msg.event, data: JSON.stringify(msg.data) })
    })

    const heartbeat = setInterval(() => {
      void stream.writeSSE({ event: 'ping', data: String(Date.now()) })
    }, 25_000)

    await new Promise<void>((resolve) => {
      stream.onAbort(() => {
        clearInterval(heartbeat)
        unsubscribe()
        resolve()
      })
    })
  })
})

app.post('/api/parties/:code/join', async (c) => {
  const authUser = await getUserBySessionToken(readBearerToken(c))
  if (!authUser) {
    return c.json({ error: 'Нужно войти или зарегистрироваться' }, 401)
  }

  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const joined = await addOrJoinParticipant(party.id, {
    name: authUser.name,
    avatarUrl: authUser.avatarUrl,
    avatarColor: authUser.avatarColor,
    authProvider: 'account',
    vkId: null,
    userId: authUser.id,
    sbpPhone: authUser.sbpPhone,
  })

  const snapshot = (await notifyRoom(code))!
  return c.json({ ...joined, snapshot }, 201)
})

app.patch('/api/parties/:code/participants/:id', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const participantId = c.req.param('id')
  const body = await readJson<{
    name: string
    sbpPhone: string
    status: ParticipantStatus
    eta: string
  }>(c)
  const participant = await updateParticipant(party.id, participantId, body)
  if (!participant) return c.json({ error: 'Участник не найден' }, 404)

  const snapshot = await notifyRoom(code)
  return c.json({ participant, snapshot })
})

app.post('/api/parties/:code/items', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const body = await readJson<{
    addedBy: string
    store: StoreId
    title: string
    url: string | null
    imageUrl: string | null
    price: number
    quantity: number
    unit: ItemUnit
    splitMode: SplitMode
    splitMemberIds: string[]
    status: ItemStatus
    note: string
  }>(c)

  if (!body.addedBy) return c.json({ error: 'Укажи участника' }, 400)
  if (!body.title?.trim()) return c.json({ error: 'Укажи название позиции' }, 400)

  const validStores: StoreId[] = ['kb', 'bristol', 'pyaterochka', 'other']
  const store: StoreId = validStores.includes(body.store as StoreId) ? (body.store as StoreId) : 'kb'

  const item = await addItem(party.id, {
    addedBy: body.addedBy,
    store,
    title: body.title,
    url: body.url ?? null,
    imageUrl: body.imageUrl ?? null,
    price: Number(body.price) || 0,
    quantity: Number(body.quantity) || 1,
    unit: body.unit,
    splitMode: body.splitMode ?? 'all',
    splitMemberIds: body.splitMemberIds ?? [],
    status: body.status === 'proposed' ? 'proposed' : 'approved',
    note: body.note ?? '',
  })

  const snapshot = await notifyRoom(code)
  return c.json({ item, snapshot }, 201)
})

app.patch('/api/parties/:code/items/:id', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const itemId = c.req.param('id')
  const body = await readJson<{
    store: StoreId
    title: string
    url: string | null
    price: number
    quantity: number
    unit: ItemUnit
    splitMode: SplitMode
    splitMemberIds: string[]
    status: ItemStatus
    purchased: boolean
    paidBy: string | null
    note: string
  }>(c)

  const item = await updateItem(party.id, itemId, body)
  if (!item) return c.json({ error: 'Позиция не найдена' }, 404)

  const snapshot = await notifyRoom(code)
  return c.json({ item, snapshot })
})

app.post('/api/parties/:code/items/:id/vote', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const itemId = c.req.param('id')
  const body = await readJson<{ participantId: string }>(c)
  if (!body.participantId) return c.json({ error: 'Укажи участника' }, 400)

  const item = await toggleItemVote(party.id, itemId, body.participantId)
  if (!item) return c.json({ error: 'Позиция не найдена' }, 404)

  const snapshot = await notifyRoom(code)
  return c.json({ item, snapshot })
})

app.delete('/api/parties/:code/items/:id', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const itemId = c.req.param('id')
  const deleted = await deleteItem(party.id, itemId)
  if (!deleted) return c.json({ error: 'Позиция не найдена' }, 404)

  const snapshot = await notifyRoom(code)
  return c.json({ ok: true, snapshot })
})

app.post('/api/parties/:code/settlements/toggle', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const body = await readJson<{
    fromParticipantId: string
    toParticipantId: string
    paid: boolean
  }>(c)

  if (!body.fromParticipantId || !body.toParticipantId) {
    return c.json({ error: 'Укажи участников перевода' }, 400)
  }

  await toggleSettlement(party.id, body.fromParticipantId, body.toParticipantId, Boolean(body.paid))
  const snapshot = await notifyRoom(code)
  return c.json({ ok: true, snapshot })
})

app.post('/api/parties/:code/admin', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const snapshot = await getPartySnapshotByCode(code)
  if (!snapshot) return c.json({ error: 'Комната не найдена' }, 404)

  const authUser = await getUserBySessionToken(readBearerToken(c))
  if (!authUser) return c.json({ error: 'Нужно войти в аккаунт' }, 401)

  const currentAdmin =
    snapshot.participants.find((p) => p.id === snapshot.party.adminParticipantId) ||
    snapshot.participants[0] ||
    null

  const isServiceCreator = authUser.login.toLowerCase() === ADMIN_LOGIN
  const isRoomAdmin = Boolean(currentAdmin && currentAdmin.userId === authUser.id)
  if (!isServiceCreator && !isRoomAdmin) {
    return c.json({ error: 'Передать админа может только текущий админ комнаты' }, 403)
  }

  const body = await readJson<{ targetParticipantId?: string }>(c)
  if (!body.targetParticipantId) {
    return c.json({ error: 'Укажи нового админа' }, 400)
  }

  const ok = await setPartyAdmin(snapshot.party.id, body.targetParticipantId)
  if (!ok) return c.json({ error: 'Участник не найден в комнате' }, 404)

  const fresh = await notifyRoom(code)
  return c.json({ ok: true, snapshot: fresh })
})

app.post('/api/parties/:code/slap-admin', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const snapshot = await getPartySnapshotByCode(code)
  if (!snapshot) return c.json({ error: 'Комната не найдена' }, 404)

  const body = await readJson<{
    fromParticipantId?: string
    targetParticipantId?: string
    kind?: SocialActionKind
  }>(c)
  const kind: SocialActionKind = body.kind === 'hug' ? 'hug' : 'slap'
  const admin =
    snapshot.participants.find((p) => p.id === snapshot.party.adminParticipantId) ||
    snapshot.participants[0] ||
    null

  const target =
    (body.targetParticipantId
      ? snapshot.participants.find((p) => p.id === body.targetParticipantId)
      : null) || admin

  if (!target) return c.json({ error: 'В комнате нет участников' }, 400)

  const authUser = await getUserBySessionToken(readBearerToken(c))
  const attacker =
    snapshot.participants.find((p) => p.id === body.fromParticipantId) ||
    (authUser ? snapshot.participants.find((p) => p.userId === authUser.id) : undefined) ||
    null

  const now = Date.now()
  const attackerKey = attacker?.id ?? (authUser ? `user:${authUser.id}` : null)
  const prevUntil = attackerKey
    ? await getParticipantSlapCooldown(snapshot.party.id, attackerKey, SLAP_COOLDOWN_MS)
    : await getPartySlapCooldown(code)
  if (prevUntil > now) {
    const remainingSeconds = Math.ceil((prevUntil - now) / 1000)
    return c.json(
      {
        error: `КД ещё ${remainingSeconds} сек`,
        cooldownUntil: prevUntil,
        remainingSeconds,
      },
      429,
    )
  }

  const cooldownUntil = now + SLAP_COOLDOWN_MS
  await setPartySlapCooldown(code, cooldownUntil)

  const fromName = attacker?.name ?? authUser?.name ?? 'Кто-то'
  const slapId = await recordAdminSlap({
    partyId: snapshot.party.id,
    fromParticipantId: attackerKey,
    fromName,
    targetParticipantId: target.id,
    kind,
  })

  const event = {
    id: slapId,
    kind,
    fromParticipantId: attacker?.id ?? null,
    fromName,
    targetParticipantId: target.id,
    targetName: target.name,
    cooldownUntil,
    at: now,
  }

  broadcastPartyEvent(code, { event: 'slap', data: event })
  return c.json({ ok: true, cooldownUntil, event })
})

app.get('/api/parties/:code/slaps/pending', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const participantId = c.req.query('participantId') || ''
  if (!participantId) return c.json({ totalCount: 0, byAttacker: [], ids: [], cooldownUntil: 0 })

  const [pending, cooldownUntil] = await Promise.all([
    getPendingAdminSlaps(party.id, participantId),
    getParticipantSlapCooldown(party.id, participantId, SLAP_COOLDOWN_MS),
  ])
  return c.json({ ...pending, cooldownUntil })
})

app.post('/api/parties/:code/slaps/ack', async (c) => {
  const code = c.req.param('code').toLowerCase()
  const party = await getPartyByCode(code)
  if (!party) return c.json({ error: 'Комната не найдена' }, 404)

  const body = await readJson<{ participantId?: string; ids?: number[] }>(c)
  if (!body.participantId) return c.json({ ok: true, count: 0 })

  const count = await ackAdminSlaps(party.id, body.participantId, body.ids)
  return c.json({ ok: true, count })
})

// Keep claimExistingParticipant imported cleanly if needed in future
void claimExistingParticipant
