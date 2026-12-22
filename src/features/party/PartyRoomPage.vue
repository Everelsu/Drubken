<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Bell,
  BellOff,
  Check,
  Copy,
  Crown,
  Hand,
  Heart,
  ListChecks,
  MapPin,
  Pencil,
} from 'lucide-vue-next'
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
import {
  PARTICIPANT_STATUS_META,
  type ItemStatus,
  type ItemUnit,
  type ParticipantStatus,
  type PartySnapshot,
  type SocialActionKind,
  type SplitMode,
  type StoreId,
} from '@/shared/types/party'
import { api, type SlapAdminEvent } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'
import { calculateSplit } from '@/shared/utils/bill-split'
import { copyToClipboard, formatPartyDate, formatRub } from '@/shared/utils/format'
import {
  getNotificationsEnabled,
  isNotificationsSupported,
  sendBrowserNotification,
  toggleNotifications,
} from '@/shared/utils/notifications'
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

// Slap / Hug participant state
const slapCooldownUntil = ref(0)
const slapRemainingSec = ref(0)
const slapping = ref(false)
const slapTargetId = ref('')
const transferAdminModal = ref<InstanceType<typeof NewModal> | null>(null)
const transferringAdmin = ref(false)
const slappedBanner = ref<{
  totalCount: number
  slapCount: number
  hugCount: number
  offline: boolean
  byAttacker: Array<{ name: string; slaps: number; hugs: number; count: number }>
} | null>(null)
const slapNotice = ref('')
const notifEnabled = ref(getNotificationsEnabled())
const notifSupported = isNotificationsSupported()
const etaDraft = ref('')
let etaSaveTimer: ReturnType<typeof setTimeout> | null = null
let slapTickTimer: ReturnType<typeof setInterval> | null = null
let slapShakeTimer: ReturnType<typeof setTimeout> | null = null
let slapBannerTimer: ReturnType<typeof setTimeout> | null = null
let slapNoticeTimer: ReturnType<typeof setTimeout> | null = null

const STATUS_OPTIONS: Array<{ value: Exclude<ParticipantStatus, ''>; label: string; dotClass: string }> = [
  { value: 'going', ...PARTICIPANT_STATUS_META.going },
  { value: 'here', ...PARTICIPANT_STATUS_META.here },
  { value: 'late', ...PARTICIPANT_STATUS_META.late },
  { value: 'maybe', ...PARTICIPANT_STATUS_META.maybe },
  { value: 'cant', ...PARTICIPANT_STATUS_META.cant },
]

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

function playHugSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const freqs = [330, 440, 554.37]
    freqs.forEach((f, idx) => {
      const start = ctx.currentTime + idx * 0.08
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, start)
      gain.gain.setValueAtTime(0.14, start)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.6)
    })
  } catch {
    // ignore
  }
}

function triggerSocialFeedback(payload: {
  totalCount: number
  slapCount: number
  hugCount: number
  offline: boolean
  byAttacker: Array<{ name: string; slaps: number; hugs: number; count: number }>
}) {
  if (payload.slapCount > 0) {
    const durationMs = Math.min(6000, 3200 + (payload.slapCount - 1) * 500)
    document.documentElement.classList.remove('drubken-shaking')
    void document.documentElement.offsetWidth
    document.documentElement.classList.add('drubken-shaking')

    if (slapShakeTimer) clearTimeout(slapShakeTimer)
    slapShakeTimer = setTimeout(() => {
      document.documentElement.classList.remove('drubken-shaking')
      slapShakeTimer = null
    }, durationMs)

    playSlapSound(payload.slapCount)
  } else {
    playHugSound()
  }

  slappedBanner.value = payload
  if (slapBannerTimer) clearTimeout(slapBannerTimer)
  slapBannerTimer = setTimeout(() => {
    slappedBanner.value = null
  }, payload.offline ? 8000 : 5000)

  if (document.visibilityState === 'hidden') {
    const title =
      payload.slapCount > 0 && payload.hugCount === 0
        ? 'Тебя отпиздили в Drubken'
        : payload.hugCount > 0 && payload.slapCount === 0
          ? 'Тебя обняли в Drubken'
          : 'Активность в Drubken'
    const fromList = payload.byAttacker.map((a) => a.name).join(', ')
    sendBrowserNotification(title, `От: ${fromList}`, 'drubken-social')
  }
}

function handleSlapEvent(ev: SlapAdminEvent) {
  if (currentParticipant.value && ev.fromParticipantId === currentParticipant.value.id) {
    syncSlapCooldown(ev.cooldownUntil)
  }
  const isHug = ev.kind === 'hug'
  if (currentParticipant.value && currentParticipant.value.id === ev.targetParticipantId) {
    triggerSocialFeedback({
      totalCount: 1,
      slapCount: isHug ? 0 : 1,
      hugCount: isHug ? 1 : 0,
      offline: false,
      byAttacker: [{ name: ev.fromName, slaps: isHug ? 0 : 1, hugs: isHug ? 1 : 0, count: 1 }],
    })
    void api.ackSlaps(code.value, currentParticipant.value.id, [ev.id]).catch(() => {})
  } else {
    slapNotice.value = isHug
      ? `${ev.fromName} обнял(а) ${ev.targetName}`
      : `${ev.fromName} пизданул(а) по ${ev.targetName}`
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
      triggerSocialFeedback({
        totalCount: res.totalCount,
        slapCount: res.slapCount,
        hugCount: res.hugCount,
        offline: offlineMode || res.totalCount > 1,
        byAttacker: res.byAttacker,
      })
      await api.ackSlaps(roomCode, participantId, res.ids)
    }
  } catch {
    // ignore
  }
}

async function handleSocialAction(kind: SocialActionKind) {
  const target = effectiveSlapTarget.value
  if (slapRemainingSec.value > 0 || slapping.value || !target) return
  slapping.value = true
  try {
    const res = await api.slapAdmin(code.value, currentParticipant.value?.id, target.id, kind)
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

async function handleToggleNotif() {
  const res = await toggleNotifications()
  notifEnabled.value = res.enabled
  if (res.denied) {
    slapNotice.value = 'Браузер заблокировал уведомления — разреши их в настройках сайта'
    if (slapNoticeTimer) clearTimeout(slapNoticeTimer)
    slapNoticeTimer = setTimeout(() => {
      slapNotice.value = ''
    }, 4000)
  } else if (res.enabled) {
    sendBrowserNotification('Drubken', 'Уведомления включены', 'drubken-enabled')
  }
}

async function handleSetMyStatus(nextStatus: ParticipantStatus) {
  if (!session.value || !currentParticipant.value) return
  const resolved: ParticipantStatus =
    currentParticipant.value.status === nextStatus ? '' : nextStatus
  const pid = session.value.participantId

  if (snapshot.value) {
    snapshot.value = {
      ...snapshot.value,
      participants: snapshot.value.participants.map((p) =>
        p.id === pid ? { ...p, status: resolved } : p,
      ),
    }
  }
  const res = await api.updateParticipant(code.value, pid, { status: resolved })
  if (pendingItemPatches.size === 0 && inFlightItemUpdates === 0) {
    snapshot.value = res.snapshot
  }
}

function handleEtaInput(val: string) {
  etaDraft.value = val
  if (!session.value) return
  const pid = session.value.participantId
  if (etaSaveTimer) clearTimeout(etaSaveTimer)
  etaSaveTimer = setTimeout(async () => {
    const res = await api.updateParticipant(code.value, pid, { eta: val })
    if (pendingItemPatches.size === 0 && inFlightItemUpdates === 0) {
      snapshot.value = res.snapshot
    }
  }, 450)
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
    const [data] = await Promise.all([api.getParty(roomCode), initAuth()])
    snapshot.value = data
    upsertRecentRoom({
      code: data.party.code,
      title: data.party.title,
      dateTime: data.party.dateTime,
      location: data.party.location,
    })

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
        if (snapshot.value && notifEnabled.value && document.visibilityState === 'hidden') {
          const prevIds = new Set(snapshot.value.items.map((i) => i.id))
          const added = fresh.items.filter(
            (i) => !prevIds.has(i.id) && i.addedBy !== session.value?.participantId,
          )
          if (added.length > 0) {
            sendBrowserNotification(
              fresh.party.title,
              `Добавили: ${added[0].title}${added.length > 1 ? ` (+${added.length - 1})` : ''}`,
              'drubken-item',
            )
          }
        }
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

watch(
  () => currentParticipant.value?.eta,
  (val) => {
    if (val !== undefined && val !== etaDraft.value) {
      etaDraft.value = val
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  unsubscribeSse?.()
  if (slapTickTimer) clearInterval(slapTickTimer)
  if (slapShakeTimer) clearTimeout(slapShakeTimer)
  if (slapBannerTimer) clearTimeout(slapBannerTimer)
  if (slapNoticeTimer) clearTimeout(slapNoticeTimer)
  if (etaSaveTimer) clearTimeout(etaSaveTimer)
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
  note?: string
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
    note?: string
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
  const pid = session.value.participantId
  if (snapshot.value) {
    snapshot.value = {
      ...snapshot.value,
      items: snapshot.value.items.map((item) => {
        if (item.id !== itemId) return item
        const has = item.votes.includes(pid)
        return {
          ...item,
          votes: has ? item.votes.filter((id) => id !== pid) : [...item.votes, pid],
        }
      }),
    }
  }
  const res = await api.voteItem(code.value, itemId, pid)
  if (pendingItemPatches.size === 0 && inFlightItemUpdates === 0) {
    snapshot.value = res.snapshot
  }
}

async function handleDeleteItem(itemId: string) {
  if (snapshot.value) {
    snapshot.value = {
      ...snapshot.value,
      items: snapshot.value.items.filter((i) => i.id !== itemId),
    }
  }
  const res = await api.deleteItem(code.value, itemId)
  if (pendingItemPatches.size === 0 && inFlightItemUpdates === 0) {
    snapshot.value = res.snapshot
  }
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

          <div class="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <IconButton
              v-if="notifSupported"
              type="base"
              size="md"
              :label="notifEnabled ? 'Уведомления включены (выключить)' : 'Включить уведомления'"
              @click="handleToggleNotif"
            >
              <Bell v-if="notifEnabled" class="h-4 w-4 text-brand" :stroke-width="1.5" aria-hidden="true" />
              <BellOff v-else class="h-4 w-4 text-secondary" :stroke-width="1.5" aria-hidden="true" />
            </IconButton>

            <Button
              type="base"
              size="md"
              class="flex-1 sm:flex-none justify-center"
              @click="copyModal?.open(activeTab === 'split' ? 'transfers' : 'items')"
            >
              <ListChecks class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              Скопировать
            </Button>

            <Button
              type="colored"
              size="md"
              class="flex-1 sm:flex-none justify-center"
              @click="copyShareLink"
            >
              <Check v-if="copiedLink" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              <Copy v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              {{ copiedLink ? 'Скопировано' : 'Ссылка' }}
            </Button>
          </div>
        </div>

        <!-- Unified Company Card: Participants, Status, Actions, Scoreboard (no line-wrap mess) -->
        <div class="card-surface divide-y divide-surface-4 overflow-hidden">
          <!-- Row 1: Participants -->
          <div class="px-3.5 py-3 sm:px-4 flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-secondary">
                Участники
                <span class="font-mono text-contrast/80 ml-1 tabular-figures">
                  {{ snapshot.participants.length }}
                </span>
              </span>
              <button
                v-if="canTransferAdmin"
                type="button"
                class="inline-flex items-center gap-1 text-xs text-secondary hover:text-contrast transition-colors duration-150"
                title="Передать права админа другому участнику"
                @click="transferAdminModal?.show()"
              >
                <Crown class="h-3.5 w-3.5 text-brand" :stroke-width="1.5" aria-hidden="true" />
                <span>Передать админа</span>
              </button>
            </div>

            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 sm:pb-0">
              <button
                v-for="p in snapshot.participants"
                :key="p.id"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shrink-0 whitespace-nowrap transition-colors duration-150 hover:border-surface-5 hover:text-contrast"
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
                <span class="font-medium">{{ p.name }}</span>
                <span
                  v-if="p.id === adminParticipant?.id"
                  class="text-[10px] font-mono text-brand border-l border-surface-4 pl-1.5"
                >
                  админ
                </span>
                <span
                  v-if="p.status && PARTICIPANT_STATUS_META[p.status]"
                  class="inline-flex items-center gap-1 text-[11px] text-secondary border-l border-surface-4 pl-1.5"
                >
                  <span
                    class="h-1.5 w-1.5 rounded-full shrink-0"
                    :class="PARTICIPANT_STATUS_META[p.status].dotClass"
                    aria-hidden="true"
                  />
                  <span>{{ PARTICIPANT_STATUS_META[p.status].label }}</span>
                  <span v-if="p.eta" class="font-mono text-contrast/80">· {{ p.eta }}</span>
                </span>
              </button>
            </div>
          </div>

          <!-- Row 2: Two clean columns on desktop, stacked cleanly on mobile -->
          <div class="grid grid-cols-1 lg:grid-cols-[1fr_auto] divide-y lg:divide-y-0 lg:divide-x divide-surface-4">
            <!-- Left: My Status -->
            <div v-if="currentParticipant" class="px-3.5 py-2.5 sm:px-4 flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
              <span class="text-[11px] text-secondary shrink-0">Мой статус</span>
              <div class="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
                <button
                  v-for="opt in STATUS_OPTIONS"
                  :key="opt.value"
                  type="button"
                  class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] shrink-0 whitespace-nowrap transition-colors duration-150"
                  :class="
                    currentParticipant.status === opt.value
                      ? 'border-surface-5 bg-surface-3 text-contrast font-medium'
                      : 'border-surface-4 bg-surface-1/60 text-secondary hover:text-contrast'
                  "
                  @click="handleSetMyStatus(opt.value)"
                >
                  <span class="h-1.5 w-1.5 rounded-full shrink-0" :class="opt.dotClass" aria-hidden="true" />
                  <span>{{ opt.label }}</span>
                </button>
              </div>
              <input
                v-if="currentParticipant.status && currentParticipant.status !== 'cant'"
                :value="etaDraft"
                type="text"
                maxlength="40"
                placeholder="к 21:00 / +15м"
                class="h-7 w-full sm:w-28 px-2.5 rounded-md border border-surface-4 bg-surface-1 text-[11px] text-contrast placeholder:text-secondary focus:outline-none focus:border-surface-5 shrink-0"
                @input="handleEtaInput(($event.target as HTMLInputElement).value)"
              />
            </div>

            <!-- Right: Slap / Hug action bar -->
            <div v-if="effectiveSlapTarget" class="px-3.5 py-2.5 sm:px-4 flex items-center">
              <div class="flex items-center w-full lg:w-auto rounded-lg border border-surface-4 bg-surface-1/70 overflow-hidden">
                <select
                  v-if="snapshot.participants.length > 1"
                  :value="effectiveSlapTarget.id"
                  aria-label="Выбрать участника"
                  class="h-8 flex-1 lg:flex-none lg:max-w-[10.5rem] min-w-0 bg-transparent pl-2.5 pr-1.5 text-xs text-contrast focus:outline-none cursor-pointer border-r border-surface-4 truncate"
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
                  class="inline-flex items-center justify-center gap-1.5 px-3 h-8 text-xs font-medium shrink-0 transition-colors duration-150 border-r border-surface-4"
                  :class="
                    slapRemainingSec > 0
                      ? 'text-secondary cursor-not-allowed font-mono tabular-figures'
                      : 'text-red hover:bg-red/15'
                  "
                  :title="
                    slapRemainingSec > 0
                      ? `Подожди ${slapRemainingSec} сек`
                      : `Пиздануть по ${effectiveSlapTarget.name}`
                  "
                  @click="handleSocialAction('slap')"
                >
                  <Hand class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                  <span>{{ slapRemainingSec > 0 ? `КД ${slapRemainingSec}с` : 'Пиздануть' }}</span>
                </button>
                <button
                  type="button"
                  :disabled="slapRemainingSec > 0 || slapping"
                  class="inline-flex items-center justify-center gap-1.5 px-3 h-8 text-xs font-medium shrink-0 transition-colors duration-150"
                  :class="
                    slapRemainingSec > 0
                      ? 'text-secondary cursor-not-allowed opacity-50'
                      : 'text-pink hover:bg-pink/15'
                  "
                  :title="
                    slapRemainingSec > 0
                      ? `Подожди ${slapRemainingSec} сек`
                      : `Обнять ${effectiveSlapTarget.name}`
                  "
                  @click="handleSocialAction('hug')"
                >
                  <Heart class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                  <span>Обнять</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Row 3: Compact room scoreboard (only if any slaps/hugs happened) -->
          <div
            v-if="snapshot.actionStats.length > 0"
            class="px-3.5 py-2 sm:px-4 bg-surface-1/40 flex items-center gap-2 overflow-x-auto no-scrollbar text-[11px] text-secondary"
          >
            <span class="shrink-0">Счёт</span>
            <span
              v-for="st in snapshot.actionStats"
              :key="st.participantId"
              class="inline-flex items-center gap-1.5 rounded-md border border-surface-4 bg-surface-2 px-2 py-0.5 font-mono shrink-0 whitespace-nowrap"
            >
              <span class="font-sans text-primary">{{ st.name }}</span>
              <span v-if="st.slaps > 0" class="text-red" title="Отпиздили">{{ st.slaps }} уд.</span>
              <span v-if="st.hugs > 0" class="text-pink" title="Обняли">{{ st.hugs }} обн.</span>
            </span>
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

    <!-- Fullscreen social action banner (slap / hug) -->
    <Teleport to="body">
      <div
        v-if="slappedBanner"
        class="fixed inset-0 z-[2000] flex items-center justify-center p-4 backdrop-blur-[2px]"
        :class="slappedBanner.slapCount > 0 ? 'bg-red/30' : 'bg-pink/20'"
        @click="slappedBanner = null"
      >
        <div
          class="max-w-md w-full rounded-xl border-2 bg-surface-1 px-6 py-6 text-center shadow-2xl flex flex-col items-center gap-3.5"
          :class="slappedBanner.slapCount > 0 ? 'border-red' : 'border-pink'"
          @click.stop
        >
          <div
            class="text-xs font-mono uppercase tracking-wider"
            :class="slappedBanner.slapCount > 0 ? 'text-red' : 'text-pink'"
          >
            <template v-if="slappedBanner.offline">
              Пока тебя не было · событий: {{ slappedBanner.totalCount }}
            </template>
            <template v-else-if="slappedBanner.slapCount > 0">
              Прилетело от {{ slappedBanner.byAttacker[0]?.name || 'кого-то' }}
            </template>
            <template v-else>
              От {{ slappedBanner.byAttacker[0]?.name || 'кого-то' }}
            </template>
          </div>
          <div class="text-2xl sm:text-3xl font-semibold tracking-tight text-contrast leading-tight">
            <template v-if="slappedBanner.slapCount > 0 && slappedBanner.hugCount > 0">
              Отпиздили {{ slappedBanner.slapCount }}× и обняли {{ slappedBanner.hugCount }}×
            </template>
            <template v-else-if="slappedBanner.slapCount > 1">
              Тебя отпиздили {{ slappedBanner.slapCount }} раз, кусок дебила
            </template>
            <template v-else-if="slappedBanner.slapCount === 1">
              Тебя отпиздили, кусок дебила
            </template>
            <template v-else-if="slappedBanner.hugCount > 1">
              Тебя обняли {{ slappedBanner.hugCount }} раз
            </template>
            <template v-else>
              Тебя обняли
            </template>
          </div>
          <div
            v-if="slappedBanner.offline || slappedBanner.byAttacker.length > 1"
            class="w-full rounded-lg border border-surface-4 bg-surface-2 divide-y divide-surface-4 text-left"
          >
            <div
              v-for="row in slappedBanner.byAttacker"
              :key="row.name"
              class="px-3.5 py-2 flex items-center justify-between text-xs gap-2"
            >
              <span class="text-contrast font-medium">{{ row.name }}</span>
              <span class="font-mono tabular-figures flex items-center gap-2">
                <span v-if="row.slaps > 0" class="text-red">{{ row.slaps }} уд.</span>
                <span v-if="row.hugs > 0" class="text-pink">{{ row.hugs }} обн.</span>
              </span>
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
