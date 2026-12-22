export type StoreId = 'kb' | 'bristol' | 'pyaterochka' | 'other'

export type SplitMode = 'all' | 'personal' | 'custom'

export type AuthProvider = 'guest' | 'vk' | 'account'

export interface UserRecord {
  id: string
  login: string
  name: string
  avatarUrl: string | null
  avatarColor: string
  sbpPhone: string
  createdAt: string
}

export interface UserRoomSummary {
  code: string
  title: string
  dateTime: string
  location: string
  createdAt: string
}

export interface PartyRecord {
  id: string
  code: string
  title: string
  dateTime: string
  location: string
  locationNote: string
  locationLat: number | null
  locationLng: number | null
  adminParticipantId: string | null
  createdAt: string
}

export type ParticipantStatus = '' | 'going' | 'here' | 'late' | 'maybe' | 'cant'
export type SocialActionKind = 'slap' | 'hug'

export interface ParticipantRecord {
  id: string
  partyId: string
  userId: string | null
  login: string | null
  name: string
  avatarUrl: string | null
  avatarColor: string
  authProvider: AuthProvider
  vkId: string | null
  sbpPhone: string
  status: ParticipantStatus
  eta: string
  createdAt: string
}

export interface PublicUserProfile {
  id: string
  login: string
  name: string
  avatarUrl: string | null
  avatarColor: string
  sbpPhone: string
  createdAt: string
  stats: {
    roomsCount: number
    itemsAddedCount: number
    slapsReceived: number
    hugsReceived: number
  }
  rooms: UserRoomSummary[]
}

export interface AdminColumnMeta {
  cid: number
  name: string
  type: string
  notnull: boolean
  dfltValue: string | null
  pk: number
}

export interface AdminTableMeta {
  name: string
  rowCount: number
  columns: AdminColumnMeta[]
}

export type ItemStatus = 'approved' | 'proposed'
export type ItemUnit = 'шт' | 'кг' | 'г' | 'л' | 'мл'

export interface ItemRecord {
  id: string
  partyId: string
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
  votes: string[]
  purchased: boolean
  paidBy: string | null
  note: string
  createdAt: string
}

export interface SettlementRecord {
  fromParticipantId: string
  toParticipantId: string
  paid: boolean
  updatedAt: string
}

export interface PartyActionStat {
  participantId: string
  name: string
  slaps: number
  hugs: number
}

export interface PartySnapshot {
  party: PartyRecord
  participants: ParticipantRecord[]
  items: ItemRecord[]
  settlements: SettlementRecord[]
  actionStats: PartyActionStat[]
}

export interface RecentCatalogItem {
  id: number
  store: StoreId
  title: string
  url: string | null
  imageUrl: string | null
  lastPrice: number
  usageCount: number
}
