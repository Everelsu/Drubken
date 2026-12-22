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

export interface StoreMeta {
  id: StoreId
  name: string
  shortName: string
  siteUrl: string
  dotClass: string
}

export const STORES: Record<StoreId, StoreMeta> = {
  kb: {
    id: 'kb',
    name: 'Красное и Белое',
    shortName: 'КБ',
    siteUrl: 'https://krasnoeibeloe.ru/',
    dotClass: 'bg-red',
  },
  bristol: {
    id: 'bristol',
    name: 'Бристоль',
    shortName: 'Бристоль',
    siteUrl: 'https://bristol.ru/',
    dotClass: 'bg-orange',
  },
  pyaterochka: {
    id: 'pyaterochka',
    name: 'Пятёрочка',
    shortName: 'Пятёрочка',
    siteUrl: 'https://5ka.ru/',
    dotClass: 'bg-green',
  },
  other: {
    id: 'other',
    name: 'Другое',
    shortName: 'Другое',
    siteUrl: '',
    dotClass: 'bg-secondary',
  },
}

export const STORE_ORDER: StoreId[] = ['kb', 'bristol', 'pyaterochka', 'other']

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

export const ITEM_UNITS: ItemUnit[] = ['шт', 'кг', 'г', 'л', 'мл']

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
  createdAt: string
}

export interface SettlementRecord {
  fromParticipantId: string
  toParticipantId: string
  paid: boolean
  updatedAt: string
}

export interface PartySnapshot {
  party: PartyRecord
  participants: ParticipantRecord[]
  items: ItemRecord[]
  settlements: SettlementRecord[]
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

export interface UrlPreviewResponse {
  store: StoreId
  url: string
  title: string
  imageUrl: string | null
  price: number | null
  fetched: boolean
}
