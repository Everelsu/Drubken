<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, Copy, Crown, Hand, ListChecks, MapPin, Pencil } from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import IconButton from '@/shared/ui/IconButton.vue'
import Input from '@/shared/ui/Input.vue'
import NewModal from '@/shared/ui/NewModal.vue'
import DateTimePicker from '@/shared/ui/DateTimePicker.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import LocationMapCard from '@/shared/ui/LocationMapCard.vue'
import LocationPickerModal, { type LocationSelection } from '@/shared/ui/LocationPickerModal.vue'
import AccountModal from '@/features/auth/AccountModal.vue'
import UserProfileModal from '@/features/profile/UserProfileModal.vue'
import AddItemBar from './components/AddItemBar.vue'
import ShoppingList from './components/ShoppingList.vue'
import BillSplitPanel from './components/BillSplitPanel.vue'
import CopyExportModal from './components/CopyExportModal.vue'
import type { ItemStatus, ItemUnit, PartySnapshot, SplitMode, StoreId } from '@/shared/types/party'
import { api, type SlapAdminEvent } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'
import { calculateSplit } from '@/shared/utils/bill-split'
import { copyToClipboard, formatPartyDate, formatRub } from '@/shared/utils/format'
import {
  clearRoomSession,
  getRoomSession,
  setRoomSession,
  upsertRecentRoom,
  type RoomSession,
} from '@/shared/utils/session'

const route = useRoute()
const router = useRouter()
const { user, initAuth, refreshMe } = useAuth()

const code = computed(() => String(route.params.code || '').toLowerCase())
const snapshot = ref<PartySnapshot | null>(null)
const loading = ref(true)
const notFound = ref(false)
const session = ref<RoomSession | null>(null)
const activeTab = ref<'cart' | 'split'>('cart')
const copiedLink = ref(false)
const copiedCode = ref(false)
const addingItem = ref(false)

const accountModal = ref<InstanceType<typeof AccountModal> | null>(null)
const profileModal = ref<InstanceType<typeof UserProfileModal> | null>(null)
const locationModal = ref<InstanceType<typeof LocationPickerModal> | null>(null)
const copyModal = ref<InstanceType<typeof CopyExportModal> | null>(null)
const editRoomModal = ref<InstanceType<typeof NewModal> | null>(null)
const editTitle = ref('')
const editDateTime = ref('')
const savingRoom = ref(false)
let unsubscribeSse: (() => void) | null = null

// Slap participant state
const slapCooldownUntil = ref(0)
const slapRemainingSec = ref(0)
const slapping = ref(false)
const slapTargetId = ref('')
const transferAdminModal = ref<InstanceType<typeof NewModal> | null>(null)
const transferringAdmin = ref(false)
const slappedBanner = ref<{
  totalCount: number
  offline: boolean
  byAttacker: Array<{ name: string; count: number }>
} | null>(null)
const slapNotice = ref('')
let slapTickTimer: ReturnType<typeof setInterval> | null = null
let slapShakeTimer: ReturnType<typeof setTimeout> | null = null
let slapBannerTimer: ReturnType<typeof setTimeout> | null = null
let slapNoticeTimer: ReturnType<typeof setTimeout> | null = null

// Optimistic item updates with debounce so +/- feels instant
const pendingItemPatches = new Map<string, Record<string, unknown>>()
const pendingItemTimers = new Map<string, ReturnType<typeof setTimeout>>()
let inFlightItemUpdates = 0

const adminParticipant = computed(() => {
  if (!snapshot.value || snapshot.value.participants.length === 0) return null
  const id = snapshot.value.party.adminParticipantId
  return (
    (id ? snapshot.value.participants.find((p) => p.id === id) : null) ||
    snapshot.value.participants[0]
  )
})

const canTransferAdmin = computed(() => {
  if (!snapshot.value || snapshot.value.participants.length < 2) return false
  if (user.value?.login.toLowerCase() === 'relsev') return true
  return Boolean(
    currentParticipant.value &&
      adminParticipant.value &&
      currentParticipant.value.id === adminParticipant.value.id,
  )
})

const effectiveSlapTarget = computed(() => {
  if (!snapshot.value || snapshot.value.participants.length === 0) return null
  return (
    snapshot.value.participants.find((p) => p.id === slapTargetId.value) ||
    adminParticipant.value ||
    snapshot.value.participants[0]
  )
})

function syncSlapCooldown(untilMs: number) {
  slapCooldownUntil.value = Math.max(slapCooldownUntil.value, untilMs)
  const update = () => {
    const diff = Math.ceil((slapCooldownUntil.value - Date.now()) / 1000)
    if (diff > 0) {
      slapRemainingSec.value = diff
    } else {
      slapRemainingSec.value = 0
      if (slapTickTimer) {
        clearInterval(slapTickTimer)
        slapTickTimer = null
      }
    }
  }
  update()
  if (slapRemainingSec.value > 0 && !slapTickTimer) {
    slapTickTimer = setInterval(update, 500)
  }
}

function playSlapSound(hits = 1) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const count = Math.min(5, Math.max(1, hits))
    for (let i = 0; i < count; i++) {
      const start = ctx.currentTime + i * 0.24
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(185, start)
      osc.frequency.exponentialRampToValueAtTime(34, start + 0.22)
      gain.gain.setValueAtTime(0.4, start)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.27)
    }
  } catch {
    // ignore autoplay restriction
  }
}

function triggerAdminShake(payload: {
  totalCount: number
  offline: boolean
  byAttacker: Array<{ name: string; count: number }>
}) {
  const durationMs = Math.min(6000, 3200 + (payload.totalCount - 1) * 500)

  document.documentElement.classList.remove('drubken-shaking')
  void document.documentElement.offsetWidth
  document.documentElement.classList.add('drubken-shaking')

  if (slapShakeTimer) clearTimeout(slapShakeTimer)
  slapShakeTimer = setTimeout(() => {
    document.documentElement.classList.remove('drubken-shaking')
    slapShakeTimer = null
  }, durationMs)

  playSlapSound(payload.totalCount)

  slappedBanner.value = payload
  if (slapBannerTimer) clearTimeout(slapBannerTimer)
  slapBannerTimer = setTimeout(() => {
    slappedBanner.value = null
  }, payload.offline ? 8000 : 5500)
}

function handleSlapEvent(ev: SlapAdminEvent) {
  syncSlapCooldown(ev.cooldownUntil)
  if (currentParticipant.value && currentParticipant.value.id === ev.targetParticipantId) {
    triggerAdminShake({
      totalCount: 1,
      offline: false,
      byAttacker: [{ name: ev.fromName, count: 1 }],
    })
    void api.ackSlaps(code.value, currentParticipant.value.id, [ev.id]).catch(() => {})
  } else {
    slapNotice.value = `${ev.fromName} пизданул(а) по ${ev.targetName}`
    if (slapNoticeTimer) clearTimeout(slapNoticeTimer)
    slapNoticeTimer = setTimeout(() => {
      slapNotice.value = ''
    }, 3500)
  }
}

async function checkPendingSlaps(roomCode: string, participantId: string, offlineMode = false) {
  try {
    const res = await api.getPendingSlaps(roomCode, participantId)
    if (res.cooldownUntil > Date.now()) {
      syncSlapCooldown(res.cooldownUntil)
    }
    if (res.totalCount > 0) {
      triggerAdminShake({
        totalCount: res.totalCount,
        offline: offlineMode || res.totalCount > 1,
        byAttacker: res.byAttacker,
      })
      await api.ackSlaps(roomCode, participantId, res.ids)
    }
  } catch {
    // ignore
  }
}

async function handleSlapTarget() {
  const target = effectiveSlapTarget.value
  if (slapRemainingSec.value > 0 || slapping.value || !target) return
  slapping.value = true
  try {
    const res = await api.slapAdmin(code.value, currentParticipant.value?.id, target.id)
    handleSlapEvent(res.event)
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    const match = msg.match(/(\d+)/)
    if (match) {
      syncSlapCooldown(Date.now() + Number(match[1]) * 1000)
    }
  } finally {
    slapping.value = false
  }
}

async function handleTransferAdmin(targetId: string) {
  if (transferringAdmin.value) return
  transferringAdmin.value = true
  try {
    const res = await api.transferAdmin(code.value, targetId)
    if (res.snapshot) snapshot.value = res.snapshot
    transferAdminModal.value?.hide()
  } finally {
    transferringAdmin.value = false
  }
}

const shareUrl = computed(() => `${window.location.origin}/p/${code.value}`)

const currentParticipant = computed(() => {
  if (!snapshot.value || !session.value) return null
  return snapshot.value.participants.find((p) => p.id === session.value?.participantId) ?? null
})

const summary = computed(() => {
  if (!snapshot.value) {
    return calculateSplit([], [], [])
  }
  return calculateSplit(
    snapshot.value.participants,
    snapshot.value.items,
    snapshot.value.settlements,
  )
})

const unpaidTransfersCount = computed(
  () => summary.value.transfers.filter((t) => !t.paid).length,
)

async function loadRoom(roomCode: string) {
  unsubscribeSse?.()
  unsubscribeSse = null
  loading.value = true
  notFound.value = false

  try {
    const data = await api.getParty(roomCode)
    snapshot.value = data
    upsertRecentRoom({
      code: data.party.code,
      title: data.party.title,
      dateTime: data.party.dateTime,
      location: data.party.location,
    })

    await initAuth()
    if (!user.value) {
      clearRoomSession(roomCode)
      session.value = null
      setTimeout(() => accountModal.value?.open('register'), 60)
    } else {
      const saved = getRoomSession(roomCode)
      if (saved && data.participants.some((p) => p.id === saved.participantId)) {
        session.value = saved
      } else {
        await joinAsAccountUser(roomCode)
      }
      if (session.value) {
        void checkPendingSlaps(roomCode, session.value.participantId, true)
      }
      await consumeBookmarkletQuery()
    }

    unsubscribeSse = api.subscribeParty(
      roomCode,
      (fresh) => {
        if (pendingItemPatches.size > 0 || inFlightItemUpdates > 0) return
        snapshot.value = fresh
      },
      handleSlapEvent,
      () => {
        if (session.value) {
          void checkPendingSlaps(roomCode, session.value.participantId, false)
        }
      },
    )
  } catch {
    notFound.value = true
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadRoom(code.value)
})

watch(code, (next) => {
  if (next) void loadRoom(next)
})

onBeforeUnmount(() => {
  unsubscribeSse?.()
  if (slapTickTimer) clearInterval(slapTickTimer)
  if (slapShakeTimer) clearTimeout(slapShakeTimer)
  if (slapBannerTimer) clearTimeout(slapBannerTimer)
  if (slapNoticeTimer) clearTimeout(slapNoticeTimer)
  for (const t of pendingItemTimers.values()) clearTimeout(t)
  pendingItemTimers.clear()
  document.documentElement.classList.remove('drubken-shaking')
})

async function copyShareLink() {
  const ok = await copyToClipboard(shareUrl.value)
  if (ok) {
    copiedLink.value = true
    setTimeout(() => {
      copiedLink.value = false
    }, 2000)
  }
}

async function copyRoomCode() {
  const ok = await copyToClipboard(code.value)
  if (ok) {
    copiedCode.value = true
    setTimeout(() => {
      copiedCode.value = false
    }, 1800)
  }
}

async function consumeBookmarkletQuery() {
  const addTitle = typeof route.query.add_title === 'string' ? route.query.add_title.trim() : ''
  if (!addTitle || !session.value) return

  const rawStore = typeof route.query.add_store === 'string' ? route.query.add_store : 'other'
  const validStores: StoreId[] = ['kb', 'bristol', 'pyaterochka', 'other']
  const store: StoreId = validStores.includes(rawStore as StoreId) ? (rawStore as StoreId) : 'other'
  const price = Math.max(0, Math.round(Number(route.query.add_price) || 0))
  const imageUrl = typeof route.query.add_img === 'string' && route.query.add_img ? route.query.add_img : null
  const url = typeof route.query.add_url === 'string' && route.query.add_url ? route.query.add_url : null

  await router.replace({ name: 'party-room', params: { code: code.value } })
  await handleAddItem({
    store,
    title: addTitle,
    url,
    imageUrl,
    price,
    quantity: 1,
    splitMode: 'all',
    splitMemberIds: [],
  })
}

async function joinAsAccountUser(roomCode: string) {
  if (!user.value) return
  const res = await api.joinParty(roomCode, {
    name: user.value.name,
    sbpPhone: user.value.sbpPhone,
    authProvider: 'account',
  })
  snapshot.value = res.snapshot
  const nextSession: RoomSession = {
    participantId: res.participant.id,
    token: res.token,
    name: res.participant.name,
    avatarUrl: res.participant.avatarUrl,
    authProvider: res.participant.authProvider,
  }
  session.value = nextSession
  setRoomSession(roomCode, nextSession)
  void refreshMe()
}

async function handleAccountAuthenticated() {
  accountModal.value?.close()
  await joinAsAccountUser(code.value)
  await consumeBookmarkletQuery()
}

async function handleAddItem(payload: {
  store: StoreId
  title: string
  url: string | null
  imageUrl: string | null
  price: number
  quantity: number
  unit?: ItemUnit
  splitMode: SplitMode
  splitMemberIds: string[]
  status?: ItemStatus
}) {
  if (!session.value) {
    accountModal.value?.open('login')
    return
  }
  addingItem.value = true
  try {
    const res = await api.addItem(code.value, {
      ...payload,
      addedBy: session.value.participantId,
    })
    snapshot.value = res.snapshot
  } finally {
    addingItem.value = false
  }
}

async function flushItemPatch(itemId: string) {
  const patch = pendingItemPatches.get(itemId)
  if (!patch) return
  pendingItemPatches.delete(itemId)
  const timer = pendingItemTimers.get(itemId)
  if (timer) {
    clearTimeout(timer)
    pendingItemTimers.delete(itemId)
  }

  inFlightItemUpdates += 1
  try {
    const res = await api.updateItem(code.value, itemId, patch)
    if (pendingItemPatches.size === 0 && inFlightItemUpdates === 1) {
      snapshot.value = res.snapshot
    }
  } finally {
    inFlightItemUpdates = Math.max(0, inFlightItemUpdates - 1)
  }
}

function handleUpdateItem(
  itemId: string,
  patch: {
    quantity?: number
    unit?: ItemUnit
    price?: number
    status?: ItemStatus
    purchased?: boolean
    paidBy?: string | null
  },
) {
  // Instant optimistic UI update
  if (snapshot.value) {
    const idx = snapshot.value.items.findIndex((i) => i.id === itemId)
    if (idx !== -1) {
      snapshot.value = {
        ...snapshot.value,
        items: snapshot.value.items.map((item, i) =>
          i === idx ? { ...item, ...patch } : item,
        ),
      }
    }
  }

  const merged = { ...(pendingItemPatches.get(itemId) ?? {}), ...patch }
  pendingItemPatches.set(itemId, merged)

  const existingTimer = pendingItemTimers.get(itemId)
  if (existingTimer) clearTimeout(existingTimer)

  // Debounce rapid +/- clicks, send instant for checkbox/status
  const shouldDebounce = patch.quantity !== undefined && patch.purchased === undefined && patch.status === undefined
  if (shouldDebounce) {
    pendingItemTimers.set(
      itemId,
      setTimeout(() => {
        void flushItemPatch(itemId)
      }, 260),
    )
  } else {
    void flushItemPatch(itemId)
  }
}

async function handleVoteItem(itemId: string) {
  if (!session.value) return
  const res = await api.voteItem(code.value, itemId, session.value.participantId)
  snapshot.value = res.snapshot
}

async function handleDeleteItem(itemId: string) {
  const res = await api.deleteItem(code.value, itemId)
  snapshot.value = res.snapshot
}

async function handleToggleSettlement(payload: {
  fromParticipantId: string
  toParticipantId: string
  paid: boolean
}) {
  const res = await api.toggleSettlement(code.value, payload)
  snapshot.value = res.snapshot
}

async function handleUpdateSbpPhone(phone: string) {
  if (!session.value) return
  const res = await api.updateParticipant(code.value, session.value.participantId, {
    sbpPhone: phone,
  })
  snapshot.value = res.snapshot
}

async function handleUpdateLocation(sel: LocationSelection) {
  const res = await api.updateParty(code.value, {
    location: sel.location,
    locationNote: sel.locationNote,
    locationLat: sel.lat,
    locationLng: sel.lng,
  })
  snapshot.value = res
}

function openEditRoom() {
  if (!snapshot.value) return
  editTitle.value = snapshot.value.party.title
  editDateTime.value = snapshot.value.party.dateTime
  editRoomModal.value?.show()
}

async function handleSaveRoom() {
  if (!editTitle.value.trim()) return
  savingRoom.value = true
  try {
    const res = await api.updateParty(code.value, {
      title: editTitle.value.trim(),
      dateTime: editDateTime.value.trim(),
    })
    snapshot.value = res
    editRoomModal.value?.hide()
  } finally {
    savingRoom.value = false
  }
}
</script>

<template>
  <div class="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
    <div v-if="loading" class="py-12 text-sm text-secondary">Загрузка...</div>

    <div v-else-if="notFound || !snapshot" class="card-surface p-8 flex flex-col items-start gap-3">
      <h1 class="text-lg font-medium text-contrast">Комната не найдена</h1>
      <p class="text-sm text-secondary">Проверь ссылку или код комнаты.</p>
      <Button type="base" size="md" @click="router.push('/')">На главную</Button>
    </div>

    <div v-else class="flex flex-col gap-6">
      <!-- Room header -->
      <header class="flex flex-col gap-4">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h1 class="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-contrast break-words">
                {{ snapshot.party.title }}
              </h1>
              <IconButton
                type="quiet"
                size="sm"
                label="Изменить название и время"
                @click="openEditRoom"
              >
                <Pencil class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              </IconButton>
            </div>
            <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary">
              <button
                type="button"
                class="inline-flex items-center gap-1 font-mono hover:text-contrast transition-colors duration-150"
                title="Скопировать код комнаты"
                @click="copyRoomCode"
              >
                <span>{{ copiedCode ? 'Код скопирован' : snapshot.party.code }}</span>
                <Check v-if="copiedCode" class="h-3 w-3 text-green" :stroke-width="1.5" aria-hidden="true" />
                <Copy v-else class="h-3 w-3" :stroke-width="1.5" aria-hidden="true" />
              </button>
              <span v-if="snapshot.party.dateTime">{{ formatPartyDate(snapshot.party.dateTime) }}</span>
              <span class="font-mono text-contrast tabular-figures">
                {{ formatRub(summary.totalPlanned) }}
              </span>
              <button
                v-if="!snapshot.party.location && !snapshot.party.locationNote && snapshot.party.locationLat === null"
                type="button"
                class="inline-flex items-center gap-1 text-secondary hover:text-contrast transition-colors duration-150"
                @click="
                  locationModal?.open({
                    location: snapshot.party.location,
                    locationNote: snapshot.party.locationNote,
                    lat: snapshot.party.locationLat,
                    lng: snapshot.party.locationLng,
                  })
                "
              >
                <MapPin class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                <span>Указать точку на карте</span>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <Button type="base" size="md" @click="copyModal?.open(activeTab === 'split' ? 'transfers' : 'items')">
              <ListChecks class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              Скопировать...
            </Button>

            <Button type="colored" size="md" @click="copyShareLink">
              <Check v-if="copiedLink" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              <Copy v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              {{ copiedLink ? 'Скопировано' : 'Ссылка' }}
            </Button>
          </div>
        </div>

        <!-- Participants row -->
        <div class="flex flex-wrap items-center gap-2 text-xs text-secondary">
          <span>Участники</span>
          <button
            v-for="p in snapshot.participants"
            :key="p.id"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors duration-150 hover:border-surface-5 hover:text-contrast"
            :class="
              p.id === currentParticipant?.id
                ? 'border-surface-5 bg-surface-3 text-contrast'
                : 'border-surface-4 bg-surface-2 text-primary'
            "
            title="Открыть профиль"
            @click="profileModal?.open({ participant: p })"
          >
            <UserAvatar
              :name="p.name"
              :avatar-url="p.avatarUrl"
              :color="p.avatarColor"
              size="xs"
            />
            <span>{{ p.name }}</span>
            <span
              v-if="p.id === adminParticipant?.id"
              class="text-[10px] font-mono text-brand border-l border-surface-4 pl-1.5"
            >
              админ
            </span>
          </button>

          <button
            v-if="canTransferAdmin"
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-surface-4 bg-surface-2 hover:border-surface-5 px-2 py-1 text-xs text-secondary hover:text-contrast transition-colors duration-150"
            title="Передать права админа другому участнику"
            @click="transferAdminModal?.show()"
          >
            <Crown class="h-3 w-3 text-brand" :stroke-width="1.5" aria-hidden="true" />
            <span>Передать админа</span>
          </button>

          <div
            v-if="effectiveSlapTarget"
            class="inline-flex items-center rounded-md border overflow-hidden"
            :class="
              slapRemainingSec > 0
                ? 'border-surface-4 bg-surface-2 opacity-75'
                : 'border-red/40 bg-red/10'
            "
          >
            <select
              v-if="snapshot.participants.length > 1"
              :value="effectiveSlapTarget.id"
              aria-label="Кого пиздануть"
              class="h-7 bg-transparent pl-2 pr-1 text-xs text-contrast focus:outline-none cursor-pointer border-r border-red/25"
              @change="slapTargetId = ($event.target as HTMLSelectElement).value"
            >
              <option
                v-for="p in snapshot.participants"
                :key="p.id"
                :value="p.id"
                class="bg-surface-2 text-contrast"
              >
                {{ p.name }}{{ p.id === adminParticipant?.id ? ' (админ)' : '' }}
              </option>
            </select>
            <button
              type="button"
              :disabled="slapRemainingSec > 0 || slapping"
              class="inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium transition-colors duration-150"
              :class="
                slapRemainingSec > 0
                  ? 'text-secondary cursor-not-allowed font-mono tabular-figures'
                  : 'text-red hover:bg-red/20'
              "
              :title="
                slapRemainingSec > 0
                  ? `Подожди ${slapRemainingSec} сек`
                  : `Пиздануть по ${effectiveSlapTarget.name}`
              "
              @click="handleSlapTarget"
            >
              <Hand class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
              <span>
                {{
                  slapRemainingSec > 0
                    ? `КД ${slapRemainingSec}с`
                    : snapshot.participants.length > 1
                      ? 'Пиздануть'
                      : 'Пиздануть админа'
                }}
              </span>
            </button>
          </div>
        </div>

        <!-- Location & map apps (Yandex Maps, Navigator, 2GIS, Google) -->
        <LocationMapCard
          :location="snapshot.party.location"
          :location-note="snapshot.party.locationNote"
          :lat="snapshot.party.locationLat"
          :lng="snapshot.party.locationLng"
          @edit="
            locationModal?.open({
              location: snapshot.party.location,
              locationNote: snapshot.party.locationNote,
              lat: snapshot.party.locationLat,
              lng: snapshot.party.locationLng,
            })
          "
        />
      </header>

      <!-- Tabs -->
      <div class="flex items-center gap-6 border-b border-surface-4">
        <button
          type="button"
          class="pb-2.5 text-sm font-medium border-b-2 -mb-px transition-colors duration-150 inline-flex items-center gap-2"
          :class="
            activeTab === 'cart'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="activeTab = 'cart'"
        >
          <span>Список</span>
          <span class="font-mono text-xs text-secondary tabular-figures">
            {{ snapshot.items.length }}
          </span>
        </button>

        <button
          type="button"
          class="pb-2.5 text-sm font-medium border-b-2 -mb-px transition-colors duration-150 inline-flex items-center gap-2"
          :class="
            activeTab === 'split'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="activeTab = 'split'"
        >
          <span>Расчёт</span>
          <span
            v-if="unpaidTransfersCount > 0"
            class="font-mono text-xs text-brand tabular-figures"
          >
            {{ unpaidTransfersCount }}
          </span>
        </button>
      </div>

      <!-- Tab: List -->
      <template v-if="activeTab === 'cart'">
        <AddItemBar
          :participants="snapshot.participants"
          :current-participant-id="currentParticipant?.id ?? null"
          :submitting="addingItem"
          @add="handleAddItem"
        />
        <ShoppingList
          :items="snapshot.items"
          :participants="snapshot.participants"
          :current-participant-id="currentParticipant?.id ?? null"
          :summary="summary"
          @update-item="handleUpdateItem"
          @vote-item="handleVoteItem"
          @delete-item="handleDeleteItem"
          @open-profile="(p) => profileModal?.open({ participant: p })"
        />
      </template>

      <!-- Tab: Split -->
      <BillSplitPanel
        v-else
        :party-title="snapshot.party.title"
        :share-url="shareUrl"
        :summary="summary"
        :current-participant="currentParticipant"
        @toggle-settlement="handleToggleSettlement"
        @update-sbp-phone="handleUpdateSbpPhone"
      />
    </div>

    <AccountModal
      ref="accountModal"
      :closable="Boolean(user)"
      @authenticated="handleAccountAuthenticated"
    />

    <LocationPickerModal ref="locationModal" @select="handleUpdateLocation" />

    <UserProfileModal ref="profileModal" />

    <!-- Fullscreen admin slapped banner -->
    <Teleport to="body">
      <div
        v-if="slappedBanner"
        class="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-red/30 backdrop-blur-[2px]"
        @click="slappedBanner = null"
      >
        <div
          class="max-w-md w-full rounded-xl border-2 border-red bg-surface-1 px-6 py-6 text-center shadow-2xl flex flex-col items-center gap-3.5"
          @click.stop
        >
          <div class="text-xs font-mono uppercase tracking-wider text-red">
            <template v-if="slappedBanner.offline">
              Пока тебя не было · ударов: {{ slappedBanner.totalCount }}
            </template>
            <template v-else>
              Прилетело от {{ slappedBanner.byAttacker[0]?.name || 'кого-то' }}
            </template>
          </div>
          <div class="text-2xl sm:text-3xl font-semibold tracking-tight text-contrast leading-tight">
            <template v-if="slappedBanner.offline && slappedBanner.totalCount > 1">
              Тебя отпиздили {{ slappedBanner.totalCount }} раз, кусок дебила
            </template>
            <template v-else>
              Тебя отпиздили, кусок дебила
            </template>
          </div>
          <div
            v-if="slappedBanner.offline || slappedBanner.byAttacker.length > 1"
            class="w-full rounded-lg border border-surface-4 bg-surface-2 divide-y divide-surface-4 text-left"
          >
            <div
              v-for="row in slappedBanner.byAttacker"
              :key="row.name"
              class="px-3.5 py-2 flex items-center justify-between text-xs"
            >
              <span class="text-contrast font-medium">{{ row.name }}</span>
              <span class="font-mono text-red tabular-figures">{{ row.count }}×</span>
            </div>
          </div>
          <Button type="base" size="sm" @click="slappedBanner = null">Понял</Button>
        </div>
      </div>

      <div
        v-if="slapNotice"
        class="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1900] rounded-lg border border-red/40 bg-surface-2 px-4 py-2 text-xs text-contrast shadow-lg"
      >
        {{ slapNotice }}
      </div>
    </Teleport>

    <CopyExportModal
      v-if="snapshot"
      ref="copyModal"
      :code="snapshot.party.code"
      :party-title="snapshot.party.title"
      :location="snapshot.party.location"
      :location-note="snapshot.party.locationNote"
      :share-url="shareUrl"
      :items="snapshot.items"
      :summary="summary"
    />

    <!-- Transfer admin modal -->
    <NewModal ref="transferAdminModal" header="Передать админа комнаты" max-width="24rem">
      <div v-if="snapshot" class="flex flex-col gap-2">
        <p class="text-xs text-secondary mb-1">
          Выбери участника, который станет новым админом комнаты.
        </p>
        <button
          v-for="p in snapshot.participants"
          :key="p.id"
          type="button"
          :disabled="transferringAdmin || p.id === adminParticipant?.id"
          class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-surface-4 bg-surface-2 hover:bg-surface-3 text-left transition-colors disabled:opacity-50"
          @click="handleTransferAdmin(p.id)"
        >
          <div class="flex items-center gap-2 min-w-0">
            <UserAvatar :name="p.name" :avatar-url="p.avatarUrl" :color="p.avatarColor" size="xs" />
            <span class="text-sm text-contrast truncate">{{ p.name }}</span>
          </div>
          <span
            v-if="p.id === adminParticipant?.id"
            class="text-[11px] font-mono text-brand shrink-0"
          >
            текущий
          </span>
          <span v-else class="text-xs text-secondary shrink-0">Назначить</span>
        </button>
      </div>
    </NewModal>

    <!-- Anyone in the room can edit title & date/time -->
    <NewModal ref="editRoomModal" header="Изменить комнату" max-width="26rem">
      <form class="flex flex-col gap-4" @submit.prevent="handleSaveRoom">
        <div class="flex flex-col gap-1.5">
          <label for="edit-room-title" class="text-xs font-medium text-primary">Название</label>
          <Input id="edit-room-title" v-model="editTitle" size="medium" clearable />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="edit-room-date" class="text-xs text-secondary">Когда</label>
          <DateTimePicker id="edit-room-date" v-model="editDateTime" />
        </div>

        <div class="flex items-center justify-end gap-2 pt-2">
          <Button type="quiet" size="md" @click="editRoomModal?.hide()">Отмена</Button>
          <Button native-type="submit" type="colored" size="md" :loading="savingRoom">
            Сохранить
          </Button>
        </div>
      </form>
    </NewModal>
  </div>
</template>
