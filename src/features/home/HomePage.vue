<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, MapPin, Trash2 } from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import IconButton from '@/shared/ui/IconButton.vue'
import Input from '@/shared/ui/Input.vue'
import DateTimePicker from '@/shared/ui/DateTimePicker.vue'
import LocationPickerModal, { type LocationSelection } from '@/shared/ui/LocationPickerModal.vue'
import AccountModal from '@/features/auth/AccountModal.vue'
import { api } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'
import { formatPartyDate } from '@/shared/utils/format'
import {
  getRecentRooms,
  removeRecentRoom,
  setRoomSession,
  upsertRecentRoom,
  type RecentRoom,
} from '@/shared/utils/session'

const router = useRouter()
const { user, serverRooms, initAuth, refreshMe } = useAuth()

const title = ref('')
const dateTime = ref('')
const location = ref('')
const locationNote = ref('')
const locationLat = ref<number | null>(null)
const locationLng = ref<number | null>(null)
const locationModal = ref<InstanceType<typeof LocationPickerModal> | null>(null)
const accountModal = ref<InstanceType<typeof AccountModal> | null>(null)
const pendingCreateAfterAuth = ref(false)
const locationSuggestions = ref<Array<{ label: string; fullName: string; lat: number; lng: number }>>([])
const suppressSuggest = ref(false)
let suggestTimer: ReturnType<typeof setTimeout> | null = null
const joinInput = ref('')
const creating = ref(false)
const createError = ref('')
const joinError = ref('')
const recentRooms = ref<RecentRoom[]>([])

const displayedRooms = computed<RecentRoom[]>(() => {
  const map = new Map<string, RecentRoom>()
  for (const r of serverRooms.value) {
    map.set(r.code, {
      code: r.code,
      title: r.title,
      dateTime: r.dateTime,
      location: r.location,
      lastVisitedAt: r.createdAt,
    })
  }
  for (const r of recentRooms.value) {
    if (!map.has(r.code)) {
      map.set(r.code, r)
    }
  }
  return Array.from(map.values())
})

onMounted(async () => {
  recentRooms.value = getRecentRooms()
  await initAuth()
})

watch(user, () => {
  recentRooms.value = getRecentRooms()
})

function handleLocationPicked(sel: LocationSelection) {
  suppressSuggest.value = true
  location.value = sel.location
  locationNote.value = sel.locationNote
  locationLat.value = sel.lat
  locationLng.value = sel.lng
  locationSuggestions.value = []
}

function pickInlineSuggestion(item: { label: string; lat: number; lng: number }) {
  suppressSuggest.value = true
  location.value = item.label
  locationLat.value = Number(item.lat.toFixed(6))
  locationLng.value = Number(item.lng.toFixed(6))
  locationSuggestions.value = []
}

watch(location, (val) => {
  if (suppressSuggest.value) {
    suppressSuggest.value = false
    return
  }
  if (suggestTimer) clearTimeout(suggestTimer)
  const q = val.trim()
  if (q.length < 3) {
    locationSuggestions.value = []
    return
  }
  suggestTimer = setTimeout(async () => {
    try {
      const res = await api.searchGeocode(q)
      locationSuggestions.value = res.results.slice(0, 5)
    } catch {
      locationSuggestions.value = []
    }
  }, 350)
})

onBeforeUnmount(() => {
  if (suggestTimer) clearTimeout(suggestTimer)
})

async function handleCreate() {
  if (!title.value.trim()) {
    createError.value = 'Укажи название'
    return
  }
  if (!user.value) {
    pendingCreateAfterAuth.value = true
    accountModal.value?.open('register')
    return
  }

  createError.value = ''
  creating.value = true
  try {
    const res = await api.createParty({
      title: title.value.trim(),
      dateTime: dateTime.value.trim(),
      location: location.value.trim(),
      locationNote: locationNote.value.trim(),
      locationLat: locationLat.value,
      locationLng: locationLng.value,
      creatorName: user.value.name,
    })

    setRoomSession(res.snapshot.party.code, {
      participantId: res.participant.id,
      token: res.token,
      name: res.participant.name,
      avatarUrl: res.participant.avatarUrl,
      authProvider: res.participant.authProvider,
    })
    upsertRecentRoom({
      code: res.snapshot.party.code,
      title: res.snapshot.party.title,
      dateTime: res.snapshot.party.dateTime,
      location: res.snapshot.party.location,
    })
    void refreshMe()

    await router.push({
      name: 'party-room',
      params: { code: res.snapshot.party.code },
    })
  } catch (err) {
    createError.value = err instanceof Error ? err.message : 'Не удалось создать комнату'
  } finally {
    creating.value = false
  }
}

function handleAuthenticated() {
  if (pendingCreateAfterAuth.value) {
    pendingCreateAfterAuth.value = false
    void handleCreate()
  }
}

function handleJoinByCode() {
  const raw = joinInput.value.trim()
  if (!raw) {
    joinError.value = 'Вставь ссылку или код'
    return
  }
  joinError.value = ''
  const match = raw.match(/\/p\/([a-z0-9]+)/i)
  const code = (match ? match[1] : raw.replace(/[^a-z0-9]/gi, '')).toLowerCase()
  if (!code) {
    joinError.value = 'Неверный код комнаты'
    return
  }
  router.push({ name: 'party-room', params: { code } })
}

function handleRemoveRecent(code: string) {
  removeRecentRoom(code)
  recentRooms.value = getRecentRooms()
}
</script>

<template>
  <div class="max-w-5xl mx-auto px-6 py-10 md:py-16">
    <div class="mb-8">
      <h1 class="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-contrast">
        Общая корзина и чек на вечер
      </h1>
      <p class="mt-2 text-sm text-secondary max-w-lg">
        Создай комнату и кинь ссылку в чат — каждый докинет позиции из КБ, Бристоля или Пятёрочки.
      </p>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Create room -->
      <form
        class="card-surface p-6 lg:col-span-7 flex flex-col gap-4"
        @submit.prevent="handleCreate"
      >
        <h2 class="text-base font-medium text-contrast">Новая комната</h2>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5 sm:col-span-2">
            <label for="party-title" class="text-xs font-medium text-primary">Название</label>
            <Input
              id="party-title"
              v-model="title"
              size="medium"
              placeholder="Выходные у Игоря"
              clearable
              :error="Boolean(createError && !title.trim())"
            />
          </div>

          <div class="flex flex-col gap-1.5">
            <label for="party-date" class="text-xs text-secondary">Когда</label>
            <DateTimePicker id="party-date" v-model="dateTime" />
          </div>

          <div class="flex flex-col gap-1.5 relative">
            <label for="party-location" class="text-xs text-secondary">Где</label>
            <div class="flex items-center gap-1.5">
              <Input
                id="party-location"
                v-model="location"
                size="standard"
                wrapper-class="flex-1"
                placeholder="Адрес. ХДЕ?"
                autocomplete="off"
                clearable
              />
              <IconButton
                type="base"
                size="md"
                label="Выбрать на карте"
                @click="
                  locationModal?.open({
                    location,
                    locationNote,
                    lat: locationLat,
                    lng: locationLng,
                  })
                "
              >
                <MapPin class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              </IconButton>
            </div>

            <!-- Live address suggestions dropdown -->
            <div
              v-if="locationSuggestions.length > 0"
              class="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-surface-5 bg-surface-2 shadow-floating divide-y divide-surface-4 overflow-hidden"
            >
              <button
                v-for="item in locationSuggestions"
                :key="`${item.lat}-${item.lng}`"
                type="button"
                class="w-full px-3 py-2 text-left hover:bg-surface-3 transition-colors flex flex-col gap-0.5"
                @click="pickInlineSuggestion(item)"
              >
                <span class="text-xs font-medium text-contrast">{{ item.label }}</span>
                <span class="text-[11px] text-secondary truncate">{{ item.fullName }}</span>
              </button>
            </div>

            <span
              v-if="locationLat !== null && locationLng !== null"
              class="text-[11px] font-mono text-secondary tabular-figures"
            >
              Точка: {{ locationLat.toFixed(4) }}, {{ locationLng.toFixed(4) }}
            </span>
          </div>

          <div class="flex flex-col gap-1.5 sm:col-span-2">
            <label for="party-location-note" class="text-xs text-secondary">
              Пометка к месту (подъезд, домофон, ориентир)
            </label>
            <Input
              id="party-location-note"
              v-model="locationNote"
              size="standard"
              placeholder="Например: 3 подъезд, домофон 45"
              clearable
            />
          </div>
        </div>

        <p v-if="createError" class="text-xs text-red">{{ createError }}</p>

        <div class="pt-2 flex items-center justify-between gap-3">
          <span v-if="!user" class="text-xs text-secondary">
            Для создания комнаты нужен аккаунт
          </span>
          <span v-else class="text-xs text-secondary">
            Создастся от имени {{ user.name }}
          </span>
          <Button native-type="submit" type="colored" size="lg" :loading="creating">
            {{ user ? 'Создать комнату' : 'Войти и создать' }}
          </Button>
        </div>
      </form>

      <!-- Side column: join + recent -->
      <div class="lg:col-span-5 flex flex-col gap-6">
        <form class="card-surface p-6 flex flex-col gap-3" @submit.prevent="handleJoinByCode">
          <h2 class="text-base font-medium text-contrast">Войти по ссылке</h2>
          <div class="flex items-center gap-2">
            <Input
              v-model="joinInput"
              size="medium"
              wrapper-class="flex-1"
              placeholder="Ссылка или код"
              aria-label="Ссылка или код комнаты"
              clearable
              :error="Boolean(joinError)"
            />
            <Button native-type="submit" type="base" size="lg">
              Открыть
            </Button>
          </div>
          <p v-if="joinError" class="text-xs text-red">{{ joinError }}</p>
        </form>

        <section v-if="displayedRooms.length > 0" class="card-surface overflow-hidden">
          <div class="px-5 py-3.5 border-b border-surface-4 flex items-center justify-between">
            <h2 class="text-sm font-medium text-contrast">
              {{ user ? 'Мои комнаты' : 'Недавние' }}
            </h2>
            <span class="font-mono text-xs text-secondary tabular-figures">
              {{ displayedRooms.length }}
            </span>
          </div>

          <div class="divide-y divide-surface-4">
            <div
              v-for="room in displayedRooms"
              :key="room.code"
              class="px-5 py-3 flex items-center justify-between gap-3 hover:bg-surface-3/60 transition-colors duration-150 cursor-pointer"
              @click="router.push({ name: 'party-room', params: { code: room.code } })"
            >
              <div class="min-w-0">
                <p class="text-sm font-medium text-contrast truncate">{{ room.title }}</p>
                <div class="mt-0.5 flex items-center gap-2 text-xs text-secondary">
                  <span class="font-mono">/p/{{ room.code }}</span>
                  <span v-if="room.dateTime">{{ formatPartyDate(room.dateTime) }}</span>
                  <span v-else-if="room.location" class="truncate">{{ room.location }}</span>
                </div>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <IconButton
                  type="quiet"
                  color="red"
                  size="sm"
                  label="Убрать из недавних"
                  @click.stop="handleRemoveRecent(room.code)"
                >
                  <Trash2 class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
                </IconButton>
                <ArrowRight class="h-4 w-4 text-secondary" :stroke-width="1.5" aria-hidden="true" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <LocationPickerModal ref="locationModal" @select="handleLocationPicked" />
    <AccountModal ref="accountModal" @authenticated="handleAuthenticated" />
  </div>
</template>
