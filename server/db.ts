import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createClient, type Client, type InValue } from '@libsql/client'
import type {
  AdminColumnMeta,
  AdminTableMeta,
  AuthProvider,
  ItemRecord,
  ItemStatus,
  ItemUnit,
  ParticipantRecord,
  ParticipantStatus,
  PartyActionStat,
  PartyRecord,
  PartySnapshot,
  PublicUserProfile,
  RecentCatalogItem,
  SettlementRecord,
  SocialActionKind,
  SplitMode,
  StoreId,
  UserRecord,
  UserRoomSummary,
} from './types.js'

function createDbClient(): Client {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim()
  if (tursoUrl) {
    return createClient({
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    })
  }

  const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'drubken.db')
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  // Normalize Windows path for libsql file: URL
  const fileUrl = `file:${dbPath.replace(/\\/g, '/')}`
  return createClient({ url: fileUrl })
}

export const db = createDbClient()

let initPromise: Promise<void> | null = null

export function ensureDbReady(): Promise<void> {
  if (!initPromise) {
    initPromise = initSchema().catch((err) => {
      initPromise = null
      throw err
    })
  }
  return initPromise
}

async function initSchema(): Promise<void> {
  const statements = [
    'PRAGMA foreign_keys = ON;',
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      login TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      avatar_url TEXT,
      avatar_color TEXT NOT NULL DEFAULT '#d99b38',
      sbp_phone TEXT NOT NULL DEFAULT '',
      vk_id TEXT,
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS parties (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      date_time TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      location_note TEXT NOT NULL DEFAULT '',
      location_lat REAL,
      location_lng REAL,
      admin_participant_id TEXT,
      slap_cooldown_until INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      avatar_url TEXT,
      avatar_color TEXT NOT NULL DEFAULT '#38bdf8',
      auth_provider TEXT NOT NULL DEFAULT 'guest',
      vk_id TEXT,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      token TEXT NOT NULL,
      sbp_phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      eta TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      added_by TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      store TEXT NOT NULL DEFAULT 'kb',
      title TEXT NOT NULL,
      url TEXT,
      image_url TEXT,
      price REAL NOT NULL DEFAULT 0,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'шт',
      split_mode TEXT NOT NULL DEFAULT 'all',
      split_member_ids TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'approved',
      votes TEXT NOT NULL DEFAULT '[]',
      purchased INTEGER NOT NULL DEFAULT 0,
      paid_by TEXT REFERENCES participants(id) ON DELETE SET NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS settlements (
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      from_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      to_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      paid INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (party_id, from_participant_id, to_participant_id)
    );`,
    `CREATE TABLE IF NOT EXISTS recent_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT,
      image_url TEXT,
      last_price REAL NOT NULL DEFAULT 0,
      usage_count INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(store, title)
    );`,
    `CREATE TABLE IF NOT EXISTS admin_slaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      from_participant_id TEXT,
      from_name TEXT NOT NULL,
      target_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'slap',
      delivered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );`,
  ]

  await db.batch(
    statements.map((sql) => ({ sql, args: [] })),
    'write',
  )

  // Fast batched check for missing columns on existing databases
  const tablesToCheck = ['parties', 'users', 'participants', 'items', 'admin_slaps'] as const
  const pragmaResults = await db.batch(
    tablesToCheck.map((t) => ({ sql: `PRAGMA table_info("${t}")`, args: [] })),
    'read',
  )

  const existingCols = new Map<string, Set<string>>()
  tablesToCheck.forEach((t, idx) => {
    existingCols.set(t, new Set(pragmaResults[idx].rows.map((r) => String(r.name))))
  })

  const alterStmts: string[] = []
  const need = (table: string, col: string, def: string) => {
    if (!existingCols.get(table)?.has(col)) {
      alterStmts.push(`ALTER TABLE "${table}" ADD COLUMN ${col} ${def};`)
    }
  }
  need('parties', 'location_lat', 'REAL')
  need('parties', 'location_lng', 'REAL')
  need('parties', 'location_note', "TEXT NOT NULL DEFAULT ''")
  need('parties', 'admin_participant_id', 'TEXT')
  need('parties', 'slap_cooldown_until', 'INTEGER NOT NULL DEFAULT 0')
  need('users', 'vk_id', 'TEXT')
  need('participants', 'user_id', 'TEXT REFERENCES users(id) ON DELETE SET NULL')
  need('participants', 'status', "TEXT NOT NULL DEFAULT ''")
  need('participants', 'eta', "TEXT NOT NULL DEFAULT ''")
  need('items', 'status', "TEXT NOT NULL DEFAULT 'approved'")
  need('items', 'votes', "TEXT NOT NULL DEFAULT '[]'")
  need('items', 'unit', "TEXT NOT NULL DEFAULT 'шт'")
  need('items', 'note', "TEXT NOT NULL DEFAULT ''")
  need('admin_slaps', 'kind', "TEXT NOT NULL DEFAULT 'slap'")

  if (alterStmts.length > 0) {
    await db.batch(
      alterStmts.map((sql) => ({ sql, args: [] })),
      'write',
    )
  }
}

async function queryAll(
  sql: string,
  args: InValue[] = [],
): Promise<Record<string, unknown>[]> {
  await ensureDbReady()
  const res = await db.execute({ sql, args })
  return res.rows as unknown as Record<string, unknown>[]
}

async function queryOne(
  sql: string,
  args: InValue[] = [],
): Promise<Record<string, unknown> | undefined> {
  const rows = await queryAll(sql, args)
  return rows[0]
}

async function execWrite(sql: string, args: InValue[] = []) {
  await ensureDbReady()
  return db.execute({ sql, args })
}

const AVATAR_COLORS = [
  '#38bdf8',
  '#1bd96a',
  '#ffa347',
  '#ff496e',
  '#4f9cff',
  '#facc15',
  '#2dd4bf',
  '#fb7185',
]

export function pickAvatarColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

function generateShortCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = crypto.randomBytes(6)
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length]
  }
  return out
}

function mapParty(row: Record<string, unknown>): PartyRecord {
  return {
    id: String(row.id),
    code: String(row.code),
    title: String(row.title),
    dateTime: String(row.date_time ?? ''),
    location: String(row.location ?? ''),
    locationNote: String(row.location_note ?? ''),
    locationLat:
      row.location_lat !== null && row.location_lat !== undefined ? Number(row.location_lat) : null,
    locationLng:
      row.location_lng !== null && row.location_lng !== undefined ? Number(row.location_lng) : null,
    adminParticipantId: row.admin_participant_id ? String(row.admin_participant_id) : null,
    createdAt: String(row.created_at),
  }
}

function mapUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    login: String(row.login),
    name: String(row.name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    avatarColor: String(row.avatar_color),
    sbpPhone: String(row.sbp_phone ?? ''),
    createdAt: String(row.created_at),
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':')
  if (!salt || !key) return false
  const derived = crypto.scryptSync(password, salt, 64)
  const keyBuf = Buffer.from(key, 'hex')
  if (derived.length !== keyBuf.length) return false
  return crypto.timingSafeEqual(derived, keyBuf)
}

export async function registerUser(input: {
  login: string
  password: string
  name: string
  avatarUrl?: string | null
  avatarColor?: string
  sbpPhone?: string
}): Promise<{ user: UserRecord; token: string }> {
  const cleanLogin = input.login.trim().toLowerCase()
  const cleanName = input.name.trim()
  const existing = await queryOne('SELECT 1 FROM users WHERE login = ?', [cleanLogin])
  if (existing) {
    throw new Error('Такой логин уже занят')
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const avatarColor = input.avatarColor?.trim() || pickAvatarColor(cleanName + id)
  const avatarUrl =
    input.avatarUrl && input.avatarUrl.length <= 120_000 ? input.avatarUrl : null
  const passwordHash = hashPassword(input.password)

  await execWrite(
    `INSERT INTO users (id, login, password_hash, name, avatar_url, avatar_color, sbp_phone, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, cleanLogin, passwordHash, cleanName, avatarUrl, avatarColor, input.sbpPhone?.trim() ?? '', now],
  )

  const token = crypto.randomBytes(32).toString('hex')
  await execWrite('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)', [
    token,
    id,
    now,
  ])

  const row = (await queryOne('SELECT * FROM users WHERE id = ?', [id]))!
  return { user: mapUser(row), token }
}

export async function loginUser(
  login: string,
  password: string,
): Promise<{ user: UserRecord; token: string } | null> {
  const cleanLogin = login.trim().toLowerCase()
  const row = await queryOne('SELECT * FROM users WHERE login = ?', [cleanLogin])
  if (!row) return null
  if (!verifyPassword(password, String(row.password_hash))) return null

  const token = crypto.randomBytes(32).toString('hex')
  const now = new Date().toISOString()
  await execWrite('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)', [
    token,
    String(row.id),
    now,
  ])
  return { user: mapUser(row), token }
}

export async function loginOrCreateVkUser(input: {
  vkId: string
  name: string
  avatarUrl?: string | null
  sbpPhone?: string
}): Promise<{ user: UserRecord; token: string }> {
  const cleanVkId = input.vkId.trim()
  const cleanName = input.name.trim() || `VK #${cleanVkId}`
  const now = new Date().toISOString()

  let row = await queryOne('SELECT * FROM users WHERE vk_id = ?', [cleanVkId])

  let userId: string
  if (row) {
    userId = String(row.id)
    const nextAvatar = input.avatarUrl ?? (row.avatar_url ? String(row.avatar_url) : null)
    await execWrite('UPDATE users SET name = ?, avatar_url = ? WHERE id = ?', [
      cleanName,
      nextAvatar,
      userId,
    ])
    row = (await queryOne('SELECT * FROM users WHERE id = ?', [userId]))!
  } else {
    userId = crypto.randomUUID()
    const avatarColor = pickAvatarColor(cleanName + userId)
    const login = `vk_${cleanVkId}`
    await execWrite(
      `INSERT INTO users (id, login, password_hash, name, avatar_url, avatar_color, sbp_phone, vk_id, created_at)
       VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)`,
      [userId, login, cleanName, input.avatarUrl ?? null, avatarColor, input.sbpPhone?.trim() ?? '', cleanVkId, now],
    )
    row = (await queryOne('SELECT * FROM users WHERE id = ?', [userId]))!
  }

  await execWrite('UPDATE participants SET user_id = ? WHERE vk_id = ? AND user_id IS NULL', [
    userId,
    cleanVkId,
  ])

  const token = crypto.randomBytes(32).toString('hex')
  await execWrite('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)', [
    token,
    userId,
    now,
  ])

  return { user: mapUser(row), token }
}

export async function getUserBySessionToken(
  token: string | null | undefined,
): Promise<UserRecord | null> {
  if (!token) return null
  const row = await queryOne(
    `SELECT u.* FROM users u
     INNER JOIN auth_sessions s ON s.user_id = u.id
     WHERE s.token = ?`,
    [token],
  )
  return row ? mapUser(row) : null
}

export async function deleteSessionToken(token: string): Promise<void> {
  await execWrite('DELETE FROM auth_sessions WHERE token = ?', [token])
}

export async function updateUserProfile(
  userId: string,
  patch: { name?: string; sbpPhone?: string; avatarUrl?: string | null; avatarColor?: string },
): Promise<UserRecord | null> {
  const row = await queryOne('SELECT * FROM users WHERE id = ?', [userId])
  if (!row) return null

  const name = patch.name !== undefined ? patch.name.trim() || String(row.name) : String(row.name)
  const sbpPhone = patch.sbpPhone !== undefined ? patch.sbpPhone.trim() : String(row.sbp_phone ?? '')
  const avatarColor =
    patch.avatarColor !== undefined
      ? patch.avatarColor.trim() || String(row.avatar_color)
      : String(row.avatar_color)
  const avatarUrl =
    patch.avatarUrl !== undefined
      ? patch.avatarUrl && patch.avatarUrl.length <= 120_000
        ? patch.avatarUrl
        : null
      : row.avatar_url
        ? String(row.avatar_url)
        : null

  await execWrite(
    'UPDATE users SET name = ?, sbp_phone = ?, avatar_url = ?, avatar_color = ? WHERE id = ?',
    [name, sbpPhone, avatarUrl, avatarColor, userId],
  )
  await execWrite(
    'UPDATE participants SET name = ?, sbp_phone = ?, avatar_url = ?, avatar_color = ? WHERE user_id = ?',
    [name, sbpPhone, avatarUrl, avatarColor, userId],
  )

  const updated = (await queryOne('SELECT * FROM users WHERE id = ?', [userId]))!
  return mapUser(updated)
}

export async function getUserRooms(userId: string): Promise<UserRoomSummary[]> {
  const rows = await queryAll(
    `SELECT DISTINCT p.code, p.title, p.date_time, p.location, p.created_at
     FROM parties p
     INNER JOIN participants m ON m.party_id = p.id
     WHERE m.user_id = ?
     ORDER BY p.created_at DESC
     LIMIT 30`,
    [userId],
  )

  return rows.map((r) => ({
    code: String(r.code),
    title: String(r.title),
    dateTime: String(r.date_time ?? ''),
    location: String(r.location ?? ''),
    createdAt: String(r.created_at),
  }))
}

const VALID_STATUSES: ParticipantStatus[] = ['', 'going', 'here', 'late', 'maybe', 'cant']

function normalizeStatus(val: unknown): ParticipantStatus {
  return VALID_STATUSES.includes(val as ParticipantStatus) ? (val as ParticipantStatus) : ''
}

function mapParticipant(row: Record<string, unknown>): ParticipantRecord {
  const provider =
    row.auth_provider === 'vk'
      ? 'vk'
      : row.auth_provider === 'account'
        ? 'account'
        : 'guest'
  return {
    id: String(row.id),
    partyId: String(row.party_id),
    userId: row.user_id ? String(row.user_id) : null,
    login: row.user_login ? String(row.user_login) : null,
    name: String(row.name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    avatarColor: String(row.avatar_color),
    authProvider: provider as AuthProvider,
    vkId: row.vk_id ? String(row.vk_id) : null,
    sbpPhone: String(row.sbp_phone ?? ''),
    status: normalizeStatus(row.status),
    eta: String(row.eta ?? ''),
    createdAt: String(row.created_at),
  }
}

const VALID_UNITS: ItemUnit[] = ['шт', 'кг', 'г', 'л', 'мл']

function normalizeUnit(u: unknown): ItemUnit {
  return VALID_UNITS.includes(u as ItemUnit) ? (u as ItemUnit) : 'шт'
}

function normalizeQty(q: unknown, unit: ItemUnit): number {
  const num = Number(q)
  if (!Number.isFinite(num) || num <= 0) return unit === 'г' || unit === 'мл' ? 100 : 1
  if (unit === 'кг' || unit === 'л') {
    return Math.max(0.1, Math.round(num * 100) / 100)
  }
  return Math.max(1, Math.round(num))
}

function mapItem(row: Record<string, unknown>): ItemRecord {
  let splitMemberIds: string[] = []
  try {
    const parsed = JSON.parse(String(row.split_member_ids || '[]'))
    if (Array.isArray(parsed)) splitMemberIds = parsed.map(String)
  } catch {
    splitMemberIds = []
  }

  let votes: string[] = []
  try {
    const parsed = JSON.parse(String(row.votes || '[]'))
    if (Array.isArray(parsed)) votes = parsed.map(String)
  } catch {
    votes = []
  }

  const unit = normalizeUnit(row.unit)

  return {
    id: String(row.id),
    partyId: String(row.party_id),
    addedBy: String(row.added_by),
    store: String(row.store) as StoreId,
    title: String(row.title),
    url: row.url ? String(row.url) : null,
    imageUrl: row.image_url ? String(row.image_url) : null,
    price: Number(row.price) || 0,
    quantity: normalizeQty(row.quantity, unit),
    unit,
    splitMode: String(row.split_mode) as SplitMode,
    splitMemberIds,
    status: (row.status === 'proposed' ? 'proposed' : 'approved') as ItemStatus,
    votes,
    purchased: Boolean(row.purchased),
    paidBy: row.paid_by ? String(row.paid_by) : null,
    note: String(row.note ?? ''),
    createdAt: String(row.created_at),
  }
}

export async function createParty(input: {
  title: string
  dateTime?: string
  location?: string
  locationNote?: string
  locationLat?: number | null
  locationLng?: number | null
  creatorName: string
  creatorAvatarUrl?: string | null
  creatorAvatarColor?: string
  creatorAuthProvider?: AuthProvider
  creatorVkId?: string | null
  creatorUserId?: string | null
  creatorSbpPhone?: string
}): Promise<{ snapshot: PartySnapshot; participant: ParticipantRecord; token: string }> {
  const partyId = crypto.randomUUID()
  let code = generateShortCode()
  while (await queryOne('SELECT 1 FROM parties WHERE code = ?', [code])) {
    code = generateShortCode()
  }
  const now = new Date().toISOString()

  const lat =
    typeof input.locationLat === 'number' && Number.isFinite(input.locationLat)
      ? input.locationLat
      : null
  const lng =
    typeof input.locationLng === 'number' && Number.isFinite(input.locationLng)
      ? input.locationLng
      : null

  await execWrite(
    'INSERT INTO parties (id, code, title, date_time, location, location_note, location_lat, location_lng, slap_cooldown_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
    [
      partyId,
      code,
      input.title.trim(),
      input.dateTime?.trim() ?? '',
      input.location?.trim() ?? '',
      input.locationNote?.trim() ?? '',
      lat,
      lng,
      now,
    ],
  )

  const { participant, token } = await addOrJoinParticipant(partyId, {
    name: input.creatorName,
    avatarUrl: input.creatorAvatarUrl ?? null,
    avatarColor: input.creatorAvatarColor,
    authProvider: input.creatorAuthProvider ?? 'guest',
    vkId: input.creatorVkId ?? null,
    userId: input.creatorUserId ?? null,
    sbpPhone: input.creatorSbpPhone ?? '',
  })

  await execWrite('UPDATE parties SET admin_participant_id = ? WHERE id = ?', [
    participant.id,
    partyId,
  ])

  const snapshot = (await getPartySnapshotByCode(code))!
  return { snapshot, participant, token }
}

export async function getPartyByCode(code: string): Promise<PartyRecord | null> {
  const row = await queryOne('SELECT * FROM parties WHERE code = ?', [code])
  return row ? mapParty(row) : null
}

export async function getParticipantSlapCooldown(
  partyId: string,
  fromParticipantId: string | null,
  cooldownMs: number,
): Promise<number> {
  if (!fromParticipantId) return 0
  const row = await queryOne(
    `SELECT created_at FROM admin_slaps
     WHERE party_id = ? AND from_participant_id = ?
     ORDER BY id DESC LIMIT 1`,
    [partyId, fromParticipantId],
  )
  if (!row?.created_at) return 0
  const lastMs = Date.parse(String(row.created_at))
  if (!Number.isFinite(lastMs)) return 0
  const until = lastMs + cooldownMs
  return until > Date.now() ? until : 0
}

export async function getPartySlapCooldown(code: string): Promise<number> {
  const row = await queryOne('SELECT slap_cooldown_until FROM parties WHERE code = ?', [code])
  return Number(row?.slap_cooldown_until) || 0
}

export async function setPartySlapCooldown(code: string, untilMs: number): Promise<void> {
  await execWrite('UPDATE parties SET slap_cooldown_until = ? WHERE code = ?', [untilMs, code])
}

export async function setPartyAdmin(partyId: string, participantId: string): Promise<boolean> {
  const member = await queryOne('SELECT id FROM participants WHERE party_id = ? AND id = ?', [
    partyId,
    participantId,
  ])
  if (!member) return false
  await execWrite('UPDATE parties SET admin_participant_id = ? WHERE id = ?', [
    participantId,
    partyId,
  ])
  return true
}

export async function adminListRoomsWithMembers(): Promise<
  Array<{
    id: string
    code: string
    title: string
    adminParticipantId: string | null
    participants: Array<{ id: string; name: string; login: string | null }>
  }>
> {
  const parties = await queryAll(
    'SELECT id, code, title, admin_participant_id FROM parties ORDER BY created_at DESC LIMIT 100',
  )
  const parts = await queryAll(
    `SELECT p.id, p.party_id, p.name, u.login AS user_login
     FROM participants p
     LEFT JOIN users u ON u.id = p.user_id
     ORDER BY p.created_at ASC`,
  )

  const byParty = new Map<string, Array<{ id: string; name: string; login: string | null }>>()
  for (const r of parts) {
    const pid = String(r.party_id)
    const list = byParty.get(pid) ?? []
    list.push({
      id: String(r.id),
      name: String(r.name),
      login: r.user_login ? String(r.user_login) : null,
    })
    byParty.set(pid, list)
  }

  return parties.map((p) => {
    const id = String(p.id)
    const members = byParty.get(id) ?? []
    const storedAdmin = p.admin_participant_id ? String(p.admin_participant_id) : null
    const effectiveAdmin =
      storedAdmin && members.some((m) => m.id === storedAdmin)
        ? storedAdmin
        : (members[0]?.id ?? null)
    return {
      id,
      code: String(p.code),
      title: String(p.title),
      adminParticipantId: effectiveAdmin,
      participants: members,
    }
  })
}

export async function getPartySnapshotByCode(code: string): Promise<PartySnapshot | null> {
  const party = await getPartyByCode(code)
  if (!party) return null

  const [participantRows, itemRows, settlementRows, actionRows] = await Promise.all([
    queryAll(
      `SELECT p.*, u.login AS user_login
       FROM participants p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.party_id = ?
       ORDER BY p.created_at ASC`,
      [party.id],
    ),
    queryAll('SELECT * FROM items WHERE party_id = ? ORDER BY created_at DESC', [party.id]),
    queryAll('SELECT * FROM settlements WHERE party_id = ?', [party.id]),
    queryAll(
      `SELECT target_participant_id, kind, COUNT(*) AS cnt
       FROM admin_slaps
       WHERE party_id = ?
       GROUP BY target_participant_id, kind`,
      [party.id],
    ),
  ])

  const settlements: SettlementRecord[] = settlementRows.map((row) => ({
    fromParticipantId: String(row.from_participant_id),
    toParticipantId: String(row.to_participant_id),
    paid: Boolean(row.paid),
    updatedAt: String(row.updated_at),
  }))

  const participants = participantRows.map(mapParticipant)
  const statMap = new Map<string, PartyActionStat>()
  for (const r of actionRows) {
    const pid = String(r.target_participant_id)
    const member = participants.find((p) => p.id === pid)
    if (!member) continue
    const entry = statMap.get(pid) ?? { participantId: pid, name: member.name, slaps: 0, hugs: 0 }
    if (String(r.kind) === 'hug') entry.hugs += Number(r.cnt) || 0
    else entry.slaps += Number(r.cnt) || 0
    statMap.set(pid, entry)
  }
  const actionStats = [...statMap.values()].sort(
    (a, b) => b.slaps + b.hugs - (a.slaps + a.hugs),
  )

  return {
    party,
    participants,
    items: itemRows.map(mapItem),
    settlements,
    actionStats,
  }
}

export async function updateParty(
  code: string,
  patch: {
    title?: string
    dateTime?: string
    location?: string
    locationNote?: string
    locationLat?: number | null
    locationLng?: number | null
  },
): Promise<PartyRecord | null> {
  const party = await getPartyByCode(code)
  if (!party) return null

  const title = patch.title !== undefined ? patch.title.trim() || party.title : party.title
  const dateTime = patch.dateTime !== undefined ? patch.dateTime.trim() : party.dateTime
  const location = patch.location !== undefined ? patch.location.trim() : party.location
  const locationNote =
    patch.locationNote !== undefined ? patch.locationNote.trim() : party.locationNote
  const locationLat = patch.locationLat !== undefined ? patch.locationLat : party.locationLat
  const locationLng = patch.locationLng !== undefined ? patch.locationLng : party.locationLng

  await execWrite(
    'UPDATE parties SET title = ?, date_time = ?, location = ?, location_note = ?, location_lat = ?, location_lng = ? WHERE id = ?',
    [title, dateTime, location, locationNote, locationLat, locationLng, party.id],
  )

  return getPartyByCode(code)
}

export async function addOrJoinParticipant(
  partyId: string,
  input: {
    name: string
    avatarUrl?: string | null
    avatarColor?: string
    authProvider?: AuthProvider
    vkId?: string | null
    userId?: string | null
    sbpPhone?: string
  },
): Promise<{ participant: ParticipantRecord; token: string }> {
  const cleanName = input.name.trim()
  const authProvider: AuthProvider =
    input.authProvider === 'vk'
      ? 'vk'
      : input.authProvider === 'account'
        ? 'account'
        : 'guest'

  if (input.userId) {
    const existing = await queryOne(
      'SELECT * FROM participants WHERE party_id = ? AND user_id = ?',
      [partyId, input.userId],
    )
    if (existing) {
      const nextAvatar =
        input.avatarUrl !== undefined
          ? input.avatarUrl
          : existing.avatar_url
            ? String(existing.avatar_url)
            : null
      const nextColor =
        input.avatarColor?.trim() || String(existing.avatar_color || pickAvatarColor(cleanName))
      await execWrite(
        'UPDATE participants SET name = ?, sbp_phone = ?, avatar_url = ?, avatar_color = ? WHERE id = ?',
        [
          cleanName,
          input.sbpPhone?.trim() ?? String(existing.sbp_phone ?? ''),
          nextAvatar,
          nextColor,
          String(existing.id),
        ],
      )
      const updated = (await queryOne('SELECT * FROM participants WHERE id = ?', [
        String(existing.id),
      ]))!
      return {
        participant: mapParticipant(updated),
        token: String(updated.token),
      }
    }
  }

  if (authProvider === 'vk' && input.vkId) {
    const existing = await queryOne(
      'SELECT * FROM participants WHERE party_id = ? AND vk_id = ?',
      [partyId, input.vkId],
    )
    if (existing) {
      const nextAvatar =
        input.avatarUrl ?? (existing.avatar_url ? String(existing.avatar_url) : null)
      await execWrite('UPDATE participants SET name = ?, avatar_url = ? WHERE id = ?', [
        cleanName,
        nextAvatar,
        String(existing.id),
      ])
      const updated = (await queryOne('SELECT * FROM participants WHERE id = ?', [
        String(existing.id),
      ]))!
      return {
        participant: mapParticipant(updated),
        token: String(updated.token),
      }
    }
  }

  const id = crypto.randomUUID()
  const token = crypto.randomBytes(24).toString('hex')
  const now = new Date().toISOString()
  const avatarColor = input.avatarColor?.trim() || pickAvatarColor(cleanName + id)

  await execWrite(
    `INSERT INTO participants (id, party_id, name, avatar_url, avatar_color, auth_provider, vk_id, user_id, token, sbp_phone, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      partyId,
      cleanName,
      input.avatarUrl ?? null,
      avatarColor,
      authProvider,
      input.vkId ?? null,
      input.userId ?? null,
      token,
      input.sbpPhone?.trim() ?? '',
      now,
    ],
  )

  const row = (await queryOne('SELECT * FROM participants WHERE id = ?', [id]))!
  return { participant: mapParticipant(row), token }
}

export async function claimExistingParticipant(
  partyId: string,
  participantId: string,
): Promise<{ participant: ParticipantRecord; token: string } | null> {
  const row = await queryOne('SELECT * FROM participants WHERE party_id = ? AND id = ?', [
    partyId,
    participantId,
  ])
  if (!row) return null
  return { participant: mapParticipant(row), token: String(row.token) }
}

export async function updateParticipant(
  partyId: string,
  participantId: string,
  patch: { name?: string; sbpPhone?: string; status?: ParticipantStatus; eta?: string },
): Promise<ParticipantRecord | null> {
  const row = await queryOne('SELECT * FROM participants WHERE party_id = ? AND id = ?', [
    partyId,
    participantId,
  ])
  if (!row) return null

  const name = patch.name !== undefined ? patch.name.trim() || String(row.name) : String(row.name)
  const sbpPhone = patch.sbpPhone !== undefined ? patch.sbpPhone.trim() : String(row.sbp_phone ?? '')
  const status = patch.status !== undefined ? normalizeStatus(patch.status) : normalizeStatus(row.status)
  const eta = patch.eta !== undefined ? patch.eta.trim().slice(0, 40) : String(row.eta ?? '')

  await execWrite('UPDATE participants SET name = ?, sbp_phone = ?, status = ?, eta = ? WHERE id = ?', [
    name,
    sbpPhone,
    status,
    eta,
    participantId,
  ])
  const updated = (await queryOne('SELECT * FROM participants WHERE id = ?', [participantId]))!
  return mapParticipant(updated)
}

export async function addItem(
  partyId: string,
  input: {
    addedBy: string
    store: StoreId
    title: string
    url?: string | null
    imageUrl?: string | null
    price: number
    quantity: number
    unit?: ItemUnit
    splitMode?: SplitMode
    splitMemberIds?: string[]
    status?: ItemStatus
    note?: string
  },
): Promise<ItemRecord> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const cleanTitle = input.title.trim()
  const price = Math.max(0, Number(input.price) || 0)
  const unit = normalizeUnit(input.unit)
  const quantity = normalizeQty(input.quantity, unit)
  const splitMode: SplitMode = input.splitMode ?? 'all'
  const splitMemberIds = Array.isArray(input.splitMemberIds) ? input.splitMemberIds : []
  const status: ItemStatus = input.status === 'proposed' ? 'proposed' : 'approved'
  const initialVotes = status === 'proposed' ? [input.addedBy] : []
  const note = (input.note ?? '').trim().slice(0, 200)

  await execWrite(
    `INSERT INTO items (id, party_id, added_by, store, title, url, image_url, price, quantity, unit, split_mode, split_member_ids, status, votes, purchased, paid_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
    [
      id,
      partyId,
      input.addedBy,
      input.store,
      cleanTitle,
      input.url?.trim() || null,
      input.imageUrl?.trim() || null,
      price,
      quantity,
      unit,
      splitMode,
      JSON.stringify(splitMemberIds),
      status,
      JSON.stringify(initialVotes),
      note,
      now,
    ],
  )

  await execWrite(
    `INSERT INTO recent_catalog (store, title, url, image_url, last_price, usage_count, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(store, title) DO UPDATE SET
       url = COALESCE(excluded.url, recent_catalog.url),
       image_url = COALESCE(excluded.image_url, recent_catalog.image_url),
       last_price = CASE WHEN excluded.last_price > 0 THEN excluded.last_price ELSE recent_catalog.last_price END,
       usage_count = recent_catalog.usage_count + 1,
       updated_at = excluded.updated_at`,
    [input.store, cleanTitle, input.url?.trim() || null, input.imageUrl?.trim() || null, price, now],
  )

  const row = (await queryOne('SELECT * FROM items WHERE id = ?', [id]))!
  return mapItem(row)
}

export async function updateItem(
  partyId: string,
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
): Promise<ItemRecord | null> {
  const row = await queryOne('SELECT * FROM items WHERE party_id = ? AND id = ?', [partyId, itemId])
  if (!row) return null

  const current = mapItem(row)
  const store = patch.store ?? current.store
  const title = patch.title !== undefined ? patch.title.trim() || current.title : current.title
  const url = patch.url !== undefined ? patch.url : current.url
  const price = patch.price !== undefined ? Math.max(0, Number(patch.price) || 0) : current.price
  const unit = patch.unit !== undefined ? normalizeUnit(patch.unit) : current.unit
  const quantity =
    patch.quantity !== undefined ? normalizeQty(patch.quantity, unit) : current.quantity
  const splitMode = patch.splitMode ?? current.splitMode
  const splitMemberIds = patch.splitMemberIds ?? current.splitMemberIds
  const status = patch.status ?? current.status
  const purchased = patch.purchased !== undefined ? patch.purchased : current.purchased
  const paidBy = patch.paidBy !== undefined ? patch.paidBy : current.paidBy
  const note = patch.note !== undefined ? patch.note.trim().slice(0, 200) : current.note

  await execWrite(
    `UPDATE items
     SET store = ?, title = ?, url = ?, price = ?, quantity = ?, unit = ?, split_mode = ?, split_member_ids = ?, status = ?, purchased = ?, paid_by = ?, note = ?
     WHERE id = ?`,
    [
      store,
      title,
      url,
      price,
      quantity,
      unit,
      splitMode,
      JSON.stringify(splitMemberIds),
      status,
      purchased ? 1 : 0,
      paidBy,
      note,
      itemId,
    ],
  )

  const updated = (await queryOne('SELECT * FROM items WHERE id = ?', [itemId]))!
  return mapItem(updated)
}

export async function toggleItemVote(
  partyId: string,
  itemId: string,
  participantId: string,
): Promise<ItemRecord | null> {
  const row = await queryOne('SELECT * FROM items WHERE party_id = ? AND id = ?', [partyId, itemId])
  if (!row) return null

  const current = mapItem(row)
  const hasVoted = current.votes.includes(participantId)
  const nextVotes = hasVoted
    ? current.votes.filter((id) => id !== participantId)
    : [...current.votes, participantId]

  await execWrite('UPDATE items SET votes = ? WHERE id = ?', [JSON.stringify(nextVotes), itemId])
  const updated = (await queryOne('SELECT * FROM items WHERE id = ?', [itemId]))!
  return mapItem(updated)
}

export async function deleteItem(partyId: string, itemId: string): Promise<boolean> {
  const res = await execWrite('DELETE FROM items WHERE party_id = ? AND id = ?', [partyId, itemId])
  return (res.rowsAffected ?? 0) > 0
}

export async function toggleSettlement(
  partyId: string,
  fromParticipantId: string,
  toParticipantId: string,
  paid: boolean,
): Promise<void> {
  const now = new Date().toISOString()
  await execWrite(
    `INSERT INTO settlements (party_id, from_participant_id, to_participant_id, paid, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(party_id, from_participant_id, to_participant_id) DO UPDATE SET
       paid = excluded.paid,
       updated_at = excluded.updated_at`,
    [partyId, fromParticipantId, toParticipantId, paid ? 1 : 0, now],
  )
}

export async function getRecentCatalog(
  store?: string,
  query?: string,
): Promise<RecentCatalogItem[]> {
  const conditions: string[] = []
  const params: InValue[] = []

  if (store && store !== 'all') {
    conditions.push('store = ?')
    params.push(store)
  }
  if (query && query.trim()) {
    conditions.push('LOWER(title) LIKE ?')
    params.push(`%${query.trim().toLowerCase()}%`)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = await queryAll(
    `SELECT * FROM recent_catalog ${where} ORDER BY updated_at DESC LIMIT 12`,
    params,
  )

  return rows
    .map((row) => ({
      id: Number(row.id),
      store: String(row.store) as StoreId,
      title: String(row.title),
      url: row.url ? String(row.url) : null,
      imageUrl: row.image_url ? String(row.image_url) : null,
      lastPrice: Number(row.last_price) || 0,
      usageCount: Number(row.usage_count) || 1,
    }))
    .filter((item) => !/^[-+−]?\s*\d+\s*%$|%\s*от\s*\d+/i.test(item.title))
    .slice(0, 6)
}

export async function deleteRecentCatalogItem(id: number): Promise<boolean> {
  const res = await execWrite('DELETE FROM recent_catalog WHERE id = ?', [id])
  return (res.rowsAffected ?? 0) > 0
}

export async function recordAdminSlap(input: {
  partyId: string
  fromParticipantId: string | null
  fromName: string
  targetParticipantId: string
  kind?: SocialActionKind
}): Promise<number> {
  const now = new Date().toISOString()
  const kind: SocialActionKind = input.kind === 'hug' ? 'hug' : 'slap'
  const res = await execWrite(
    `INSERT INTO admin_slaps (party_id, from_participant_id, from_name, target_participant_id, kind, delivered, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
    [input.partyId, input.fromParticipantId, input.fromName, input.targetParticipantId, kind, now],
  )
  return Number(res.lastInsertRowid ?? 0)
}

export async function getPendingAdminSlaps(
  partyId: string,
  targetParticipantId: string,
): Promise<{
  totalCount: number
  slapCount: number
  hugCount: number
  byAttacker: Array<{ name: string; slaps: number; hugs: number; count: number }>
  ids: number[]
}> {
  const rows = await queryAll(
    `SELECT id, from_name, kind
     FROM admin_slaps
     WHERE party_id = ? AND target_participant_id = ? AND delivered = 0
     ORDER BY id ASC`,
    [partyId, targetParticipantId],
  )

  const map = new Map<string, { slaps: number; hugs: number }>()
  const ids: number[] = []
  let slapCount = 0
  let hugCount = 0

  for (const r of rows) {
    ids.push(Number(r.id))
    const name = String(r.from_name || 'Кто-то')
    const kind = String(r.kind) === 'hug' ? 'hug' : 'slap'
    const entry = map.get(name) ?? { slaps: 0, hugs: 0 }
    if (kind === 'hug') {
      entry.hugs += 1
      hugCount += 1
    } else {
      entry.slaps += 1
      slapCount += 1
    }
    map.set(name, entry)
  }

  const byAttacker = [...map.entries()]
    .map(([name, c]) => ({ name, slaps: c.slaps, hugs: c.hugs, count: c.slaps + c.hugs }))
    .sort((a, b) => b.count - a.count)

  return {
    totalCount: ids.length,
    slapCount,
    hugCount,
    byAttacker,
    ids,
  }
}

export async function ackAdminSlaps(
  partyId: string,
  targetParticipantId: string,
  ids?: number[],
): Promise<number> {
  if (Array.isArray(ids) && ids.length > 0) {
    const cleanIds = ids.map(Number).filter((n) => Number.isFinite(n))
    if (cleanIds.length === 0) return 0
    const placeholders = cleanIds.map(() => '?').join(', ')
    const res = await execWrite(
      `UPDATE admin_slaps SET delivered = 1
       WHERE party_id = ? AND target_participant_id = ? AND id IN (${placeholders})`,
      [partyId, targetParticipantId, ...cleanIds],
    )
    return res.rowsAffected ?? 0
  }

  const res = await execWrite(
    `UPDATE admin_slaps SET delivered = 1
     WHERE party_id = ? AND target_participant_id = ? AND delivered = 0`,
    [partyId, targetParticipantId],
  )
  return res.rowsAffected ?? 0
}

export async function getPublicUserProfile(
  loginOrId: string,
  viewerUserId: string | null,
  isAdmin: boolean,
): Promise<PublicUserProfile | null> {
  const needle = loginOrId.trim()
  if (!needle) return null

  const row = await queryOne(
    'SELECT * FROM users WHERE LOWER(login) = LOWER(?) OR id = ? LIMIT 1',
    [needle, needle],
  )
  if (!row) return null

  const user = mapUser(row)

  const [roomsCountRow, itemsCountRow, socialRows] = await Promise.all([
    queryOne('SELECT COUNT(DISTINCT party_id) AS cnt FROM participants WHERE user_id = ?', [user.id]),
    queryOne(
      `SELECT COUNT(*) AS cnt
       FROM items i
       INNER JOIN participants p ON p.id = i.added_by
       WHERE p.user_id = ?`,
      [user.id],
    ),
    queryAll(
      `SELECT s.kind, COUNT(*) AS cnt
       FROM admin_slaps s
       INNER JOIN participants p ON p.id = s.target_participant_id
       WHERE p.user_id = ?
       GROUP BY s.kind`,
      [user.id],
    ),
  ])

  let slapsReceived = 0
  let hugsReceived = 0
  for (const r of socialRows) {
    if (String(r.kind) === 'hug') hugsReceived += Number(r.cnt) || 0
    else slapsReceived += Number(r.cnt) || 0
  }

  let rooms: UserRoomSummary[] = []
  if (isAdmin || viewerUserId === user.id) {
    rooms = await getUserRooms(user.id)
  } else if (viewerUserId) {
    const sharedRows = await queryAll(
      `SELECT DISTINCT p.code, p.title, p.date_time, p.location, p.created_at
       FROM parties p
       INNER JOIN participants m1 ON m1.party_id = p.id AND m1.user_id = ?
       INNER JOIN participants m2 ON m2.party_id = p.id AND m2.user_id = ?
       ORDER BY p.created_at DESC
       LIMIT 20`,
      [user.id, viewerUserId],
    )
    rooms = sharedRows.map((r) => ({
      code: String(r.code),
      title: String(r.title),
      dateTime: String(r.date_time ?? ''),
      location: String(r.location ?? ''),
      createdAt: String(r.created_at),
    }))
  }

  return {
    id: user.id,
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
    avatarColor: user.avatarColor,
    sbpPhone: user.sbpPhone,
    createdAt: user.createdAt,
    stats: {
      roomsCount: Number(roomsCountRow?.cnt) || 0,
      itemsAddedCount: Number(itemsCountRow?.cnt) || 0,
      slapsReceived,
      hugsReceived,
    },
    rooms,
  }
}

// --- Admin DB management (only for @relsev) ---

async function assertValidTableName(table: string): Promise<string> {
  const rows = await queryAll(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  )
  const found = rows.find((r) => String(r.name) === table)
  if (!found) {
    throw new Error(`Таблица "${table}" не найдена`)
  }
  return String(found.name)
}

async function getTableColumns(table: string): Promise<AdminColumnMeta[]> {
  const safeTable = await assertValidTableName(table)
  const raw = await queryAll(`PRAGMA table_info("${safeTable}")`)
  return raw.map((c) => ({
    cid: Number(c.cid),
    name: String(c.name),
    type: String(c.type ?? ''),
    notnull: Boolean(c.notnull),
    dfltValue: c.dflt_value !== null && c.dflt_value !== undefined ? String(c.dflt_value) : null,
    pk: Number(c.pk) || 0,
  }))
}

export async function adminListTables(): Promise<AdminTableMeta[]> {
  const tables = await queryAll(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
  )

  const out: AdminTableMeta[] = []
  for (const row of tables) {
    const name = String(row.name)
    const [countRow, columns] = await Promise.all([
      queryOne(`SELECT COUNT(*) AS cnt FROM "${name}"`),
      getTableColumns(name),
    ])
    out.push({
      name,
      rowCount: Number(countRow?.cnt) || 0,
      columns,
    })
  }
  return out
}

export async function adminGetTableRows(
  table: string,
  opts: { search?: string; limit?: number; offset?: number } = {},
): Promise<{
  table: string
  columns: AdminColumnMeta[]
  total: number
  rows: Record<string, unknown>[]
}> {
  const safeTable = await assertValidTableName(table)
  const columns = await getTableColumns(safeTable)
  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50))
  const offset = Math.max(0, Number(opts.offset) || 0)
  const search = (opts.search || '').trim()

  if (search && columns.length > 0) {
    const like = `%${search.toLowerCase()}%`
    const whereClause = columns
      .map((c) => `LOWER(CAST("${c.name}" AS TEXT)) LIKE ?`)
      .join(' OR ')
    const params: InValue[] = columns.map(() => like)
    const [totalRow, rows] = await Promise.all([
      queryOne(`SELECT COUNT(*) AS cnt FROM "${safeTable}" WHERE ${whereClause}`, params),
      queryAll(
        `SELECT rowid AS __rowid, * FROM "${safeTable}" WHERE ${whereClause} ORDER BY rowid DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      ),
    ])
    return { table: safeTable, columns, total: Number(totalRow?.cnt) || 0, rows }
  }

  const [totalRow, rows] = await Promise.all([
    queryOne(`SELECT COUNT(*) AS cnt FROM "${safeTable}"`),
    queryAll(
      `SELECT rowid AS __rowid, * FROM "${safeTable}" ORDER BY rowid DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    ),
  ])
  return { table: safeTable, columns, total: Number(totalRow?.cnt) || 0, rows }
}

function coerceSqlValue(val: unknown): InValue {
  if (val === null || val === undefined) return null
  if (typeof val === 'number') return Number.isFinite(val) ? val : null
  if (typeof val === 'boolean') return val ? 1 : 0
  return String(val)
}

export async function adminInsertRow(
  table: string,
  values: Record<string, unknown>,
): Promise<{ rowid: number }> {
  const safeTable = await assertValidTableName(table)
  const columns = await getTableColumns(safeTable)
  const allowed = new Set(columns.map((c) => c.name))

  const entries = Object.entries(values).filter(([k]) => allowed.has(k))
  if (entries.length === 0) {
    throw new Error('Нет допустимых колонок для вставки')
  }

  const colNames = entries.map(([k]) => `"${k}"`).join(', ')
  const placeholders = entries.map(() => '?').join(', ')
  const params = entries.map(([, v]) => coerceSqlValue(v))

  const res = await execWrite(
    `INSERT INTO "${safeTable}" (${colNames}) VALUES (${placeholders})`,
    params,
  )
  return { rowid: Number(res.lastInsertRowid ?? 0) }
}

export async function adminUpdateRow(
  table: string,
  rowid: number,
  values: Record<string, unknown>,
): Promise<{ changes: number }> {
  const safeTable = await assertValidTableName(table)
  const columns = await getTableColumns(safeTable)
  const allowed = new Set(columns.map((c) => c.name))

  const entries = Object.entries(values).filter(([k]) => allowed.has(k))
  if (entries.length === 0) {
    throw new Error('Нет колонок для обновления')
  }

  const setClause = entries.map(([k]) => `"${k}" = ?`).join(', ')
  const params: InValue[] = [...entries.map(([, v]) => coerceSqlValue(v)), rowid]

  const res = await execWrite(`UPDATE "${safeTable}" SET ${setClause} WHERE rowid = ?`, params)
  return { changes: res.rowsAffected ?? 0 }
}

export async function adminDeleteRow(table: string, rowid: number): Promise<{ changes: number }> {
  const safeTable = await assertValidTableName(table)
  const res = await execWrite(`DELETE FROM "${safeTable}" WHERE rowid = ?`, [rowid])
  return { changes: res.rowsAffected ?? 0 }
}

export async function adminExecSql(sql: string): Promise<{
  mode: 'query' | 'exec'
  columns: string[]
  rows: Record<string, unknown>[]
  changes: number
}> {
  const trimmed = sql.trim()
  if (!trimmed) throw new Error('Пустой SQL-запрос')

  await ensureDbReady()
  const isSelect = /^(select|pragma|with|explain)\b/i.test(trimmed)
  const res = await db.execute(trimmed)

  if (isSelect) {
    const rows = (res.rows as unknown as Record<string, unknown>[]).slice(0, 500)
    const columns = res.columns ?? (rows.length > 0 ? Object.keys(rows[0]) : [])
    return { mode: 'query', columns, rows, changes: 0 }
  }

  return { mode: 'exec', columns: [], rows: [], changes: res.rowsAffected ?? 0 }
}
