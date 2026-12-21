import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type {
  AdminColumnMeta,
  AdminTableMeta,
  AuthProvider,
  ItemRecord,
  ItemStatus,
  ItemUnit,
  ParticipantRecord,
  PartyRecord,
  PartySnapshot,
  PublicUserProfile,
  RecentCatalogItem,
  SettlementRecord,
  SplitMode,
  StoreId,
  UserRecord,
  UserRoomSummary,
} from './types.ts'

const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'drubken.db')
fs.mkdirSync(path.dirname(dbPath), { recursive: true })

export const db = new DatabaseSync(dbPath)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    login TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar_url TEXT,
    avatar_color TEXT NOT NULL DEFAULT '#d99b38',
    sbp_phone TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS parties (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    date_time TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    location_note TEXT NOT NULL DEFAULT '',
    location_lat REAL,
    location_lng REAL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    avatar_url TEXT,
    avatar_color TEXT NOT NULL DEFAULT '#38bdf8',
    auth_provider TEXT NOT NULL DEFAULT 'guest',
    vk_id TEXT,
    token TEXT NOT NULL,
    sbp_phone TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    added_by TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    store TEXT NOT NULL DEFAULT 'kb',
    title TEXT NOT NULL,
    url TEXT,
    image_url TEXT,
    price REAL NOT NULL DEFAULT 0,
    quantity INTEGER NOT NULL DEFAULT 1,
    split_mode TEXT NOT NULL DEFAULT 'all',
    split_member_ids TEXT NOT NULL DEFAULT '[]',
    purchased INTEGER NOT NULL DEFAULT 0,
    paid_by TEXT REFERENCES participants(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settlements (
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    from_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    to_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    paid INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (party_id, from_participant_id, to_participant_id)
  );

  CREATE TABLE IF NOT EXISTS recent_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    image_url TEXT,
    last_price REAL NOT NULL DEFAULT 0,
    usage_count INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE(store, title)
  );

  CREATE TABLE IF NOT EXISTS admin_slaps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    from_participant_id TEXT,
    from_name TEXT NOT NULL,
    target_participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    delivered INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
`)

// Safe migration for existing databases without location_lat / location_lng
const partyColumns = db.prepare('PRAGMA table_info(parties)').all() as { name: string }[]
const colNames = new Set(partyColumns.map((c) => c.name))
if (!colNames.has('location_lat')) {
  db.exec('ALTER TABLE parties ADD COLUMN location_lat REAL;')
}
if (!colNames.has('location_lng')) {
  db.exec('ALTER TABLE parties ADD COLUMN location_lng REAL;')
}
if (!colNames.has('location_note')) {
  db.exec("ALTER TABLE parties ADD COLUMN location_note TEXT NOT NULL DEFAULT '';")
}

const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
const userColNames = new Set(userColumns.map((c) => c.name))
if (!userColNames.has('vk_id')) {
  db.exec('ALTER TABLE users ADD COLUMN vk_id TEXT;')
}

const partColumns = db.prepare('PRAGMA table_info(participants)').all() as { name: string }[]
const partColNames = new Set(partColumns.map((c) => c.name))
if (!partColNames.has('user_id')) {
  db.exec('ALTER TABLE participants ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL;')
}

const itemColumns = db.prepare('PRAGMA table_info(items)').all() as { name: string }[]
const itemColNames = new Set(itemColumns.map((c) => c.name))
if (!itemColNames.has('status')) {
  db.exec("ALTER TABLE items ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';")
}
if (!itemColNames.has('votes')) {
  db.exec("ALTER TABLE items ADD COLUMN votes TEXT NOT NULL DEFAULT '[]';")
}
if (!itemColNames.has('unit')) {
  db.exec("ALTER TABLE items ADD COLUMN unit TEXT NOT NULL DEFAULT 'шт';")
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

export function registerUser(input: {
  login: string
  password: string
  name: string
  avatarUrl?: string | null
  avatarColor?: string
  sbpPhone?: string
}): { user: UserRecord; token: string } {
  const cleanLogin = input.login.trim().toLowerCase()
  const cleanName = input.name.trim()
  const existing = db.prepare('SELECT 1 FROM users WHERE login = ?').get(cleanLogin)
  if (existing) {
    throw new Error('Такой логин уже занят')
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const avatarColor = input.avatarColor?.trim() || pickAvatarColor(cleanName + id)
  const avatarUrl =
    input.avatarUrl && input.avatarUrl.length <= 120_000 ? input.avatarUrl : null
  const passwordHash = hashPassword(input.password)

  db.prepare(
    `INSERT INTO users (id, login, password_hash, name, avatar_url, avatar_color, sbp_phone, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, cleanLogin, passwordHash, cleanName, avatarUrl, avatarColor, input.sbpPhone?.trim() ?? '', now)

  const token = crypto.randomBytes(32).toString('hex')
  db.prepare('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    id,
    now,
  )

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>
  return { user: mapUser(row), token }
}

export function loginUser(login: string, password: string): { user: UserRecord; token: string } | null {
  const cleanLogin = login.trim().toLowerCase()
  const row = db.prepare('SELECT * FROM users WHERE login = ?').get(cleanLogin) as
    | Record<string, unknown>
    | undefined
  if (!row) return null
  if (!verifyPassword(password, String(row.password_hash))) return null

  const token = crypto.randomBytes(32).toString('hex')
  const now = new Date().toISOString()
  db.prepare('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    String(row.id),
    now,
  )
  return { user: mapUser(row), token }
}

export function loginOrCreateVkUser(input: {
  vkId: string
  name: string
  avatarUrl?: string | null
  sbpPhone?: string
}): { user: UserRecord; token: string } {
  const cleanVkId = input.vkId.trim()
  const cleanName = input.name.trim() || `VK #${cleanVkId}`
  const now = new Date().toISOString()

  let row = db.prepare('SELECT * FROM users WHERE vk_id = ?').get(cleanVkId) as
    | Record<string, unknown>
    | undefined

  let userId: string
  if (row) {
    userId = String(row.id)
    const nextAvatar = input.avatarUrl ?? (row.avatar_url ? String(row.avatar_url) : null)
    db.prepare('UPDATE users SET name = ?, avatar_url = ? WHERE id = ?').run(
      cleanName,
      nextAvatar,
      userId,
    )
    row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
  } else {
    userId = crypto.randomUUID()
    const avatarColor = pickAvatarColor(cleanName + userId)
    const login = `vk_${cleanVkId}`
    db.prepare(
      `INSERT INTO users (id, login, password_hash, name, avatar_url, avatar_color, sbp_phone, vk_id, created_at)
       VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      login,
      cleanName,
      input.avatarUrl ?? null,
      avatarColor,
      input.sbpPhone?.trim() ?? '',
      cleanVkId,
      now,
    )
    row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
  }

  // Link any previous room participations from this VK ID to this account
  db.prepare('UPDATE participants SET user_id = ? WHERE vk_id = ? AND user_id IS NULL').run(
    userId,
    cleanVkId,
  )

  const token = crypto.randomBytes(32).toString('hex')
  db.prepare('INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    now,
  )

  return { user: mapUser(row), token }
}

export function getUserBySessionToken(token: string | null | undefined): UserRecord | null {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT u.* FROM users u
       INNER JOIN auth_sessions s ON s.user_id = u.id
       WHERE s.token = ?`,
    )
    .get(token) as Record<string, unknown> | undefined
  return row ? mapUser(row) : null
}

export function deleteSessionToken(token: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token)
}

export function updateUserProfile(
  userId: string,
  patch: { name?: string; sbpPhone?: string; avatarUrl?: string | null; avatarColor?: string },
): UserRecord | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined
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

  db.prepare(
    'UPDATE users SET name = ?, sbp_phone = ?, avatar_url = ?, avatar_color = ? WHERE id = ?',
  ).run(name, sbpPhone, avatarUrl, avatarColor, userId)
  // Keep participant records in sync across rooms
  db.prepare(
    'UPDATE participants SET name = ?, sbp_phone = ?, avatar_url = ?, avatar_color = ? WHERE user_id = ?',
  ).run(name, sbpPhone, avatarUrl, avatarColor, userId)

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
  return mapUser(updated)
}

export function getUserRooms(userId: string): UserRoomSummary[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT p.code, p.title, p.date_time, p.location, p.created_at
       FROM parties p
       INNER JOIN participants m ON m.party_id = p.id
       WHERE m.user_id = ?
       ORDER BY p.created_at DESC
       LIMIT 30`,
    )
    .all(userId) as Record<string, unknown>[]

  return rows.map((r) => ({
    code: String(r.code),
    title: String(r.title),
    dateTime: String(r.date_time ?? ''),
    location: String(r.location ?? ''),
    createdAt: String(r.created_at),
  }))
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
    const parsed = JSON.parse(String(row.split_member_ids ?? '[]'))
    if (Array.isArray(parsed)) {
      splitMemberIds = parsed.map(String)
    }
  } catch {
    splitMemberIds = []
  }
  let votes: string[] = []
  try {
    const parsedVotes = JSON.parse(String(row.votes ?? '[]'))
    if (Array.isArray(parsedVotes)) {
      votes = parsedVotes.map(String)
    }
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
    createdAt: String(row.created_at),
  }
}

export function createParty(input: {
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
  creatorUserId?: string | null
  creatorSbpPhone?: string
}): { snapshot: PartySnapshot; participant: ParticipantRecord; token: string } {
  const partyId = crypto.randomUUID()
  let code = generateShortCode()
  while (db.prepare('SELECT 1 FROM parties WHERE code = ?').get(code)) {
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

  db.prepare(
    'INSERT INTO parties (id, code, title, date_time, location, location_note, location_lat, location_lng, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    partyId,
    code,
    input.title.trim(),
    input.dateTime?.trim() ?? '',
    input.location?.trim() ?? '',
    input.locationNote?.trim() ?? '',
    lat,
    lng,
    now,
  )

  const { participant, token } = addOrJoinParticipant(partyId, {
    name: input.creatorName,
    avatarUrl: input.creatorAvatarUrl ?? null,
    authProvider: input.creatorAuthProvider ?? 'guest',
    vkId: input.creatorVkId ?? null,
    userId: input.creatorUserId ?? null,
    sbpPhone: input.creatorSbpPhone ?? '',
  })

  const snapshot = getPartySnapshotByCode(code)!
  return { snapshot, participant, token }
}

export function getPartyByCode(code: string): PartyRecord | null {
  const row = db.prepare('SELECT * FROM parties WHERE code = ?').get(code) as
    | Record<string, unknown>
    | undefined
  return row ? mapParty(row) : null
}

export function getPartySnapshotByCode(code: string): PartySnapshot | null {
  const party = getPartyByCode(code)
  if (!party) return null

  const participantRows = db
    .prepare(
      `SELECT p.*, u.login AS user_login
       FROM participants p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.party_id = ?
       ORDER BY p.created_at ASC`,
    )
    .all(party.id) as Record<string, unknown>[]

  const itemRows = db
    .prepare('SELECT * FROM items WHERE party_id = ? ORDER BY created_at DESC')
    .all(party.id) as Record<string, unknown>[]

  const settlementRows = db
    .prepare('SELECT * FROM settlements WHERE party_id = ?')
    .all(party.id) as Record<string, unknown>[]

  const settlements: SettlementRecord[] = settlementRows.map((row) => ({
    fromParticipantId: String(row.from_participant_id),
    toParticipantId: String(row.to_participant_id),
    paid: Boolean(row.paid),
    updatedAt: String(row.updated_at),
  }))

  return {
    party,
    participants: participantRows.map(mapParticipant),
    items: itemRows.map(mapItem),
    settlements,
  }
}

export function updateParty(
  code: string,
  patch: {
    title?: string
    dateTime?: string
    location?: string
    locationNote?: string
    locationLat?: number | null
    locationLng?: number | null
  },
): PartyRecord | null {
  const party = getPartyByCode(code)
  if (!party) return null

  const title = patch.title !== undefined ? patch.title.trim() || party.title : party.title
  const dateTime = patch.dateTime !== undefined ? patch.dateTime.trim() : party.dateTime
  const location = patch.location !== undefined ? patch.location.trim() : party.location
  const locationNote =
    patch.locationNote !== undefined ? patch.locationNote.trim() : party.locationNote
  const locationLat = patch.locationLat !== undefined ? patch.locationLat : party.locationLat
  const locationLng = patch.locationLng !== undefined ? patch.locationLng : party.locationLng

  db.prepare(
    'UPDATE parties SET title = ?, date_time = ?, location = ?, location_note = ?, location_lat = ?, location_lng = ? WHERE id = ?',
  ).run(title, dateTime, location, locationNote, locationLat, locationLng, party.id)

  return getPartyByCode(code)
}

export function addOrJoinParticipant(
  partyId: string,
  input: {
    name: string
    avatarUrl?: string | null
    authProvider?: AuthProvider
    vkId?: string | null
    userId?: string | null
    sbpPhone?: string
  },
): { participant: ParticipantRecord; token: string } {
  const cleanName = input.name.trim()
  const authProvider: AuthProvider =
    input.authProvider === 'vk'
      ? 'vk'
      : input.authProvider === 'account'
        ? 'account'
        : 'guest'

  // If logged-in account user already joined this party, return their existing record & token
  if (input.userId) {
    const existing = db
      .prepare('SELECT * FROM participants WHERE party_id = ? AND user_id = ?')
      .get(partyId, input.userId) as Record<string, unknown> | undefined
    if (existing) {
      const nextAvatar =
        input.avatarUrl !== undefined
          ? input.avatarUrl
          : existing.avatar_url
            ? String(existing.avatar_url)
            : null
      db.prepare('UPDATE participants SET name = ?, sbp_phone = ?, avatar_url = ? WHERE id = ?').run(
        cleanName,
        input.sbpPhone?.trim() ?? String(existing.sbp_phone ?? ''),
        nextAvatar,
        String(existing.id),
      )
      const updated = db
        .prepare('SELECT * FROM participants WHERE id = ?')
        .get(String(existing.id)) as Record<string, unknown>
      return {
        participant: mapParticipant(updated),
        token: String(updated.token),
      }
    }
  }

  // If VK user already joined this party, return their existing record & token
  if (authProvider === 'vk' && input.vkId) {
    const existing = db
      .prepare('SELECT * FROM participants WHERE party_id = ? AND vk_id = ?')
      .get(partyId, input.vkId) as Record<string, unknown> | undefined

    if (existing) {
      const nextAvatar =
        input.avatarUrl ?? (existing.avatar_url ? String(existing.avatar_url) : null)
      db.prepare('UPDATE participants SET name = ?, avatar_url = ? WHERE id = ?').run(
        cleanName,
        nextAvatar,
        String(existing.id),
      )
      const updated = db
        .prepare('SELECT * FROM participants WHERE id = ?')
        .get(String(existing.id)) as Record<string, unknown>
      return {
        participant: mapParticipant(updated),
        token: String(updated.token),
      }
    }
  }

  const id = crypto.randomUUID()
  const token = crypto.randomBytes(24).toString('hex')
  const now = new Date().toISOString()
  const avatarColor = pickAvatarColor(cleanName + id)

  db.prepare(
    `INSERT INTO participants (id, party_id, name, avatar_url, avatar_color, auth_provider, vk_id, user_id, token, sbp_phone, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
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
  )

  const row = db.prepare('SELECT * FROM participants WHERE id = ?').get(id) as Record<string, unknown>
  return { participant: mapParticipant(row), token }
}

export function claimExistingParticipant(
  partyId: string,
  participantId: string,
): { participant: ParticipantRecord; token: string } | null {
  const row = db
    .prepare('SELECT * FROM participants WHERE party_id = ? AND id = ?')
    .get(partyId, participantId) as Record<string, unknown> | undefined
  if (!row) return null
  return { participant: mapParticipant(row), token: String(row.token) }
}

export function updateParticipant(
  partyId: string,
  participantId: string,
  patch: { name?: string; sbpPhone?: string },
): ParticipantRecord | null {
  const row = db
    .prepare('SELECT * FROM participants WHERE party_id = ? AND id = ?')
    .get(partyId, participantId) as Record<string, unknown> | undefined
  if (!row) return null

  const name = patch.name !== undefined ? patch.name.trim() || String(row.name) : String(row.name)
  const sbpPhone = patch.sbpPhone !== undefined ? patch.sbpPhone.trim() : String(row.sbp_phone ?? '')

  db.prepare('UPDATE participants SET name = ?, sbp_phone = ? WHERE id = ?').run(
    name,
    sbpPhone,
    participantId,
  )
  const updated = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantId) as Record<
    string,
    unknown
  >
  return mapParticipant(updated)
}

export function addItem(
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
  },
): ItemRecord {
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

  db.prepare(
    `INSERT INTO items (id, party_id, added_by, store, title, url, image_url, price, quantity, unit, split_mode, split_member_ids, status, votes, purchased, paid_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
  ).run(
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
    now,
  )

  // Save to recent_catalog for future quick-picks
  db.prepare(
    `INSERT INTO recent_catalog (store, title, url, image_url, last_price, usage_count, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(store, title) DO UPDATE SET
       url = COALESCE(excluded.url, recent_catalog.url),
       image_url = COALESCE(excluded.image_url, recent_catalog.image_url),
       last_price = CASE WHEN excluded.last_price > 0 THEN excluded.last_price ELSE recent_catalog.last_price END,
       usage_count = recent_catalog.usage_count + 1,
       updated_at = excluded.updated_at`,
  ).run(input.store, cleanTitle, input.url?.trim() || null, input.imageUrl?.trim() || null, price, now)

  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Record<string, unknown>
  return mapItem(row)
}

export function updateItem(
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
  },
): ItemRecord | null {
  const row = db
    .prepare('SELECT * FROM items WHERE party_id = ? AND id = ?')
    .get(partyId, itemId) as Record<string, unknown> | undefined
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

  db.prepare(
    `UPDATE items
     SET store = ?, title = ?, url = ?, price = ?, quantity = ?, unit = ?, split_mode = ?, split_member_ids = ?, status = ?, purchased = ?, paid_by = ?
     WHERE id = ?`,
  ).run(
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
    itemId,
  )

  const updated = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as Record<string, unknown>
  return mapItem(updated)
}

export function toggleItemVote(
  partyId: string,
  itemId: string,
  participantId: string,
): ItemRecord | null {
  const row = db
    .prepare('SELECT * FROM items WHERE party_id = ? AND id = ?')
    .get(partyId, itemId) as Record<string, unknown> | undefined
  if (!row) return null

  const current = mapItem(row)
  const hasVoted = current.votes.includes(participantId)
  const nextVotes = hasVoted
    ? current.votes.filter((id) => id !== participantId)
    : [...current.votes, participantId]

  db.prepare('UPDATE items SET votes = ? WHERE id = ?').run(JSON.stringify(nextVotes), itemId)
  const updated = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as Record<string, unknown>
  return mapItem(updated)
}

export function deleteItem(partyId: string, itemId: string): boolean {
  const result = db.prepare('DELETE FROM items WHERE party_id = ? AND id = ?').run(partyId, itemId)
  return Number(result.changes) > 0
}

export function toggleSettlement(
  partyId: string,
  fromParticipantId: string,
  toParticipantId: string,
  paid: boolean,
): void {
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO settlements (party_id, from_participant_id, to_participant_id, paid, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(party_id, from_participant_id, to_participant_id) DO UPDATE SET
       paid = excluded.paid,
       updated_at = excluded.updated_at`,
  ).run(partyId, fromParticipantId, toParticipantId, paid ? 1 : 0, now)
}

export function getRecentCatalog(store?: string, query?: string): RecentCatalogItem[] {
  const conditions: string[] = []
  const params: (string | number)[] = []

  if (store && store !== 'all') {
    conditions.push('store = ?')
    params.push(store)
  }
  if (query && query.trim()) {
    conditions.push('LOWER(title) LIKE ?')
    params.push(`%${query.trim().toLowerCase()}%`)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM recent_catalog ${where} ORDER BY updated_at DESC LIMIT 12`)
    .all(...params) as Record<string, unknown>[]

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

export function deleteRecentCatalogItem(id: number): boolean {
  const res = db.prepare('DELETE FROM recent_catalog WHERE id = ?').run(id)
  return Number(res.changes) > 0
}

export function recordAdminSlap(input: {
  partyId: string
  fromParticipantId: string | null
  fromName: string
  targetParticipantId: string
}): number {
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO admin_slaps (party_id, from_participant_id, from_name, target_participant_id, delivered, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
    )
    .run(input.partyId, input.fromParticipantId, input.fromName, input.targetParticipantId, now)
  return Number(res.lastInsertRowid)
}

export function getPendingAdminSlaps(
  partyId: string,
  targetParticipantId: string,
): {
  totalCount: number
  byAttacker: Array<{ name: string; count: number }>
  ids: number[]
} {
  const rows = db
    .prepare(
      `SELECT id, from_name
       FROM admin_slaps
       WHERE party_id = ? AND target_participant_id = ? AND delivered = 0
       ORDER BY id ASC`,
    )
    .all(partyId, targetParticipantId) as Array<{ id: number; from_name: string }>

  const counts = new Map<string, number>()
  const ids: number[] = []
  for (const r of rows) {
    ids.push(Number(r.id))
    const name = String(r.from_name || 'Кто-то')
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }

  const byAttacker = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)

  return {
    totalCount: ids.length,
    byAttacker,
    ids,
  }
}

export function ackAdminSlaps(
  partyId: string,
  targetParticipantId: string,
  ids?: number[],
): number {
  if (Array.isArray(ids) && ids.length > 0) {
    const cleanIds = ids.map(Number).filter((n) => Number.isFinite(n))
    if (cleanIds.length === 0) return 0
    const placeholders = cleanIds.map(() => '?').join(', ')
    const res = db
      .prepare(
        `UPDATE admin_slaps SET delivered = 1
         WHERE party_id = ? AND target_participant_id = ? AND id IN (${placeholders})`,
      )
      .run(partyId, targetParticipantId, ...cleanIds)
    return Number(res.changes)
  }

  const res = db
    .prepare(
      `UPDATE admin_slaps SET delivered = 1
       WHERE party_id = ? AND target_participant_id = ? AND delivered = 0`,
    )
    .run(partyId, targetParticipantId)
  return Number(res.changes)
}

export function getPublicUserProfile(
  loginOrId: string,
  viewerUserId: string | null,
  isAdmin: boolean,
): PublicUserProfile | null {
  const needle = loginOrId.trim()
  if (!needle) return null

  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(login) = LOWER(?) OR id = ? LIMIT 1')
    .get(needle, needle) as Record<string, unknown> | undefined
  if (!row) return null

  const user = mapUser(row)

  const roomsCountRow = db
    .prepare('SELECT COUNT(DISTINCT party_id) AS cnt FROM participants WHERE user_id = ?')
    .get(user.id) as { cnt?: number } | undefined

  const itemsCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM items i
       INNER JOIN participants p ON p.id = i.added_by
       WHERE p.user_id = ?`,
    )
    .get(user.id) as { cnt?: number } | undefined

  let rooms: UserRoomSummary[] = []
  if (isAdmin || viewerUserId === user.id) {
    rooms = getUserRooms(user.id)
  } else if (viewerUserId) {
    const sharedRows = db
      .prepare(
        `SELECT DISTINCT p.code, p.title, p.date_time, p.location, p.created_at
         FROM parties p
         INNER JOIN participants m1 ON m1.party_id = p.id AND m1.user_id = ?
         INNER JOIN participants m2 ON m2.party_id = p.id AND m2.user_id = ?
         ORDER BY p.created_at DESC
         LIMIT 20`,
      )
      .all(user.id, viewerUserId) as Record<string, unknown>[]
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
    },
    rooms,
  }
}

// --- Admin DB management (only for @relsev) ---

function assertValidTableName(table: string): string {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[]
  const found = rows.find((r) => r.name === table)
  if (!found) {
    throw new Error(`Таблица "${table}" не найдена`)
  }
  return found.name
}

function getTableColumns(table: string): AdminColumnMeta[] {
  const safeTable = assertValidTableName(table)
  const raw = db.prepare(`PRAGMA table_info("${safeTable}")`).all() as Record<string, unknown>[]
  return raw.map((c) => ({
    cid: Number(c.cid),
    name: String(c.name),
    type: String(c.type ?? ''),
    notnull: Boolean(c.notnull),
    dfltValue: c.dflt_value !== null && c.dflt_value !== undefined ? String(c.dflt_value) : null,
    pk: Number(c.pk) || 0,
  }))
}

export function adminListTables(): AdminTableMeta[] {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
    )
    .all() as { name: string }[]

  return tables.map(({ name }) => {
    const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${name}"`).get() as { cnt?: number }
    return {
      name,
      rowCount: Number(countRow?.cnt) || 0,
      columns: getTableColumns(name),
    }
  })
}

export function adminGetTableRows(
  table: string,
  opts: { search?: string; limit?: number; offset?: number } = {},
): {
  table: string
  columns: AdminColumnMeta[]
  total: number
  rows: Record<string, unknown>[]
} {
  const safeTable = assertValidTableName(table)
  const columns = getTableColumns(safeTable)
  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50))
  const offset = Math.max(0, Number(opts.offset) || 0)
  const search = (opts.search || '').trim()

  if (search && columns.length > 0) {
    const like = `%${search.toLowerCase()}%`
    const whereClause = columns
      .map((c) => `LOWER(CAST("${c.name}" AS TEXT)) LIKE ?`)
      .join(' OR ')
    const params = columns.map(() => like)
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM "${safeTable}" WHERE ${whereClause}`)
      .get(...params) as { cnt?: number }
    const rows = db
      .prepare(
        `SELECT rowid AS __rowid, * FROM "${safeTable}" WHERE ${whereClause} ORDER BY rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Record<string, unknown>[]
    return { table: safeTable, columns, total: Number(totalRow?.cnt) || 0, rows }
  }

  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${safeTable}"`).get() as {
    cnt?: number
  }
  const rows = db
    .prepare(`SELECT rowid AS __rowid, * FROM "${safeTable}" ORDER BY rowid DESC LIMIT ? OFFSET ?`)
    .all(limit, offset) as Record<string, unknown>[]
  return { table: safeTable, columns, total: Number(totalRow?.cnt) || 0, rows }
}

function coerceSqlValue(val: unknown): string | number | null {
  if (val === null || val === undefined) return null
  if (typeof val === 'number') return Number.isFinite(val) ? val : null
  if (typeof val === 'boolean') return val ? 1 : 0
  return String(val)
}

export function adminInsertRow(
  table: string,
  values: Record<string, unknown>,
): { rowid: number } {
  const safeTable = assertValidTableName(table)
  const columns = getTableColumns(safeTable)
  const allowed = new Set(columns.map((c) => c.name))

  const entries = Object.entries(values).filter(([k]) => allowed.has(k))
  if (entries.length === 0) {
    throw new Error('Нет допустимых колонок для вставки')
  }

  const colNames = entries.map(([k]) => `"${k}"`).join(', ')
  const placeholders = entries.map(() => '?').join(', ')
  const params = entries.map(([, v]) => coerceSqlValue(v))

  const res = db
    .prepare(`INSERT INTO "${safeTable}" (${colNames}) VALUES (${placeholders})`)
    .run(...params)
  return { rowid: Number(res.lastInsertRowid) }
}

export function adminUpdateRow(
  table: string,
  rowid: number,
  values: Record<string, unknown>,
): { changes: number } {
  const safeTable = assertValidTableName(table)
  const columns = getTableColumns(safeTable)
  const allowed = new Set(columns.map((c) => c.name))

  const entries = Object.entries(values).filter(([k]) => allowed.has(k))
  if (entries.length === 0) {
    throw new Error('Нет колонок для обновления')
  }

  const setClause = entries.map(([k]) => `"${k}" = ?`).join(', ')
  const params = entries.map(([, v]) => coerceSqlValue(v))

  const res = db
    .prepare(`UPDATE "${safeTable}" SET ${setClause} WHERE rowid = ?`)
    .run(...params, rowid)
  return { changes: Number(res.changes) }
}

export function adminDeleteRow(table: string, rowid: number): { changes: number } {
  const safeTable = assertValidTableName(table)
  const res = db.prepare(`DELETE FROM "${safeTable}" WHERE rowid = ?`).run(rowid)
  return { changes: Number(res.changes) }
}

export function adminExecSql(sql: string): {
  mode: 'query' | 'exec'
  columns: string[]
  rows: Record<string, unknown>[]
  changes: number
} {
  const trimmed = sql.trim()
  if (!trimmed) throw new Error('Пустой SQL-запрос')

  const isSelect = /^(select|pragma|with|explain)\b/i.test(trimmed)
  if (isSelect) {
    const stmt = db.prepare(trimmed)
    const rows = stmt.all() as Record<string, unknown>[]
    const columns = rows.length > 0 ? Object.keys(rows[0]) : []
    return { mode: 'query', columns, rows: rows.slice(0, 500), changes: 0 }
  }

  const stmt = db.prepare(trimmed)
  const res = stmt.run()
  return { mode: 'exec', columns: [], rows: [], changes: Number(res.changes) || 0 }
}
