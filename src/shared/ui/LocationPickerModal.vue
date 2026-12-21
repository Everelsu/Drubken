<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import { LocateFixed, Search } from 'lucide-vue-next'
import NewModal from './NewModal.vue'
import Input from './Input.vue'
import Button from './Button.vue'
import { api } from '@/shared/utils/api'

export interface LocationSelection {
  location: string
  locationNote: string
  lat: number | null
  lng: number | null
}

const LAST_CENTER_KEY = 'drubken:last-map-center'

const emit = defineEmits<{
  select: [value: LocationSelection]
}>()

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const mapEl = ref<HTMLElement | null>(null)

const searchQuery = ref('')
const searching = ref(false)
const searchResults = ref<Array<{ label: string; fullName: string; lat: number; lng: number }>>([])
const locating = ref(false)
const reversing = ref(false)
const geoStatus = ref('')

const pickedAddress = ref('')
const pickedNote = ref('')
const pickedLat = ref<number | null>(null)
const pickedLng = ref<number | null>(null)

let map: L.Map | null = null
let marker: L.Marker | null = null
let searchTimer: ReturnType<typeof setTimeout> | null = null

const pinIcon = L.divIcon({
  className: 'drubken-map-pin',
  html: '<div class="drubken-pin-dot"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
})

function loadSavedCenter(): { lat: number; lng: number } | null {
  try {
    const raw = localStorage.getItem(LAST_CENTER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { lat?: number; lng?: number }
    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
      return { lat: parsed.lat, lng: parsed.lng }
    }
  } catch {
    // ignore
  }
  return null
}

function saveCenter(lat: number, lng: number) {
  try {
    localStorage.setItem(LAST_CENTER_KEY, JSON.stringify({ lat, lng }))
  } catch {
    // ignore
  }
}

function destroyMap() {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
  if (map) {
    map.remove()
    map = null
    marker = null
  }
}

function placeMarker(lat: number, lng: number, pan = true) {
  pickedLat.value = Number(lat.toFixed(6))
  pickedLng.value = Number(lng.toFixed(6))
  saveCenter(lat, lng)
  if (!map) return
  if (marker) {
    marker.setLatLng([lat, lng])
  } else {
    marker = L.marker([lat, lng], { icon: pinIcon, draggable: true }).addTo(map)
    marker.on('dragend', () => {
      const pos = marker?.getLatLng()
      if (pos) {
        pickedLat.value = Number(pos.lat.toFixed(6))
        pickedLng.value = Number(pos.lng.toFixed(6))
        saveCenter(pos.lat, pos.lng)
        void reverseLookup(pos.lat, pos.lng)
      }
    })
  }
  if (pan) {
    map.setView([lat, lng], Math.max(map.getZoom(), 15))
  }
}

async function reverseLookup(lat: number, lng: number) {
  reversing.value = true
  try {
    const res = await api.reverseGeocode(lat, lng)
    if (res.label) {
      pickedAddress.value = res.label
    }
  } catch {
    // keep manual address
  } finally {
    reversing.value = false
  }
}

function initMap(initialLat: number | null, initialLng: number | null) {
  destroyMap()
  if (!mapEl.value) return

  const saved = loadSavedCenter()
  const centerLat = initialLat ?? saved?.lat ?? 55.7558
  const centerLng = initialLng ?? saved?.lng ?? 37.6173
  const zoom = initialLat !== null ? 16 : saved ? 13 : 10

  map = L.map(mapEl.value, {
    center: [centerLat, centerLng],
    zoom,
    zoomControl: true,
    attributionControl: false,
  })

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
  }).addTo(map)

  if (initialLat !== null && initialLng !== null) {
    placeMarker(initialLat, initialLng, false)
  } else {
    // No point yet: automatically try centering on user's real geolocation
    autoLocateUser()
  }

  map.on('click', (e: L.LeafletMouseEvent) => {
    placeMarker(e.latlng.lat, e.latlng.lng, false)
    void reverseLookup(e.latlng.lat, e.latlng.lng)
  })

  setTimeout(() => map?.invalidateSize(), 120)
}

function autoLocateUser() {
  if (!navigator.geolocation) return
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (!map || pickedLat.value !== null) return
      saveCenter(pos.coords.latitude, pos.coords.longitude)
      map.setView([pos.coords.latitude, pos.coords.longitude], 14)
    },
    () => {
      // silent fallback when permission is denied or unavailable
    },
    { enableHighAccuracy: false, timeout: 4000, maximumAge: 300_000 },
  )
}

function open(initial?: Partial<LocationSelection>) {
  pickedAddress.value = initial?.location ?? ''
  pickedNote.value = initial?.locationNote ?? ''
  pickedLat.value = initial?.lat ?? null
  pickedLng.value = initial?.lng ?? null
  searchQuery.value = ''
  searchResults.value = []
  geoStatus.value = ''
  modalRef.value?.show()
  nextTick(() => {
    initMap(pickedLat.value, pickedLng.value)
  })
}

function close() {
  destroyMap()
  modalRef.value?.hide()
}

async function runSearch(query: string) {
  const q = query.trim()
  if (q.length < 2) {
    searchResults.value = []
    return
  }
  searching.value = true
  geoStatus.value = ''
  try {
    const center = map?.getCenter()
    const bias = center ? { lat: center.lat, lng: center.lng } : loadSavedCenter()
    const res = await api.searchGeocode(q, bias)
    searchResults.value = res.results
    if (res.results.length === 0) {
      geoStatus.value = 'Ничего не нашлось — попробуй уточнить город или улицу'
    }
  } catch {
    geoStatus.value = 'Не удалось выполнить поиск'
  } finally {
    searching.value = false
  }
}

watch(searchQuery, (val) => {
  if (searchTimer) clearTimeout(searchTimer)
  const trimmed = val.trim()
  if (trimmed.length < 2) {
    searchResults.value = []
    geoStatus.value = ''
    return
  }
  searchTimer = setTimeout(() => {
    void runSearch(trimmed)
  }, 350)
})

function pickSearchResult(item: { label: string; lat: number; lng: number }) {
  pickedAddress.value = item.label
  searchQuery.value = ''
  searchResults.value = []
  geoStatus.value = ''
  placeMarker(item.lat, item.lng, true)
}

function locateMe() {
  if (!navigator.geolocation) {
    geoStatus.value = 'Геолокация не поддерживается браузером'
    return
  }
  locating.value = true
  geoStatus.value = ''
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locating.value = false
      placeMarker(pos.coords.latitude, pos.coords.longitude, true)
      void reverseLookup(pos.coords.latitude, pos.coords.longitude)
    },
    () => {
      locating.value = false
      geoStatus.value = 'Нет доступа к геопозиции'
    },
    { enableHighAccuracy: true, timeout: 8000 },
  )
}

function confirm() {
  emit('select', {
    location: pickedAddress.value.trim(),
    locationNote: pickedNote.value.trim(),
    lat: pickedLat.value,
    lng: pickedLng.value,
  })
  close()
}

onBeforeUnmount(destroyMap)

defineExpose({ open, close })
</script>

<template>
  <NewModal ref="modalRef" header="Место сбора" max-width="40rem" @hide="destroyMap">
    <div class="flex flex-col gap-3">
      <!-- Live search + My location -->
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <form class="flex-1 flex items-center gap-2" @submit.prevent="runSearch(searchQuery)">
          <Input
            v-model="searchQuery"
            size="medium"
            wrapper-class="flex-1"
            placeholder="Введи улицу, дом или место"
            aria-label="Поиск адреса"
            clearable
          >
            <template #leading>
              <Search class="h-4 w-4" :stroke-width="1.5" />
            </template>
          </Input>
        </form>

        <Button type="base" size="lg" :loading="locating" @click="locateMe">
          <LocateFixed class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          Моё место
        </Button>
      </div>

      <!-- Live suggestions -->
      <div
        v-if="searchResults.length > 0"
        class="rounded-lg border border-surface-5 bg-surface-3 divide-y divide-surface-4 overflow-hidden max-h-48 overflow-y-auto"
      >
        <button
          v-for="item in searchResults"
          :key="`${item.lat}-${item.lng}`"
          type="button"
          class="w-full px-3 py-2.5 text-left hover:bg-surface-2 transition-colors flex flex-col gap-0.5"
          @click="pickSearchResult(item)"
        >
          <span class="text-xs font-medium text-contrast">{{ item.label }}</span>
          <span class="text-[11px] text-secondary truncate">{{ item.fullName }}</span>
        </button>
      </div>

      <p v-if="searching && searchResults.length === 0" class="text-xs text-secondary">
        Ищем варианты...
      </p>
      <p v-else-if="geoStatus" class="text-xs text-secondary">{{ geoStatus }}</p>

      <!-- Leaflet map -->
      <div
        ref="mapEl"
        class="drubken-map h-[42vh] min-h-[220px] max-h-[340px] w-full rounded-lg border border-surface-4 overflow-hidden bg-surface-1"
      />

      <!-- Address + separate Note -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="flex flex-col gap-1">
          <label for="picked-address" class="text-xs text-secondary">
            {{ reversing ? 'Адрес (определяем...)' : 'Адрес' }}
          </label>
          <Input
            id="picked-address"
            v-model="pickedAddress"
            size="standard"
            placeholder="Кликни по карте или впиши"
            clearable
          />
        </div>

        <div class="flex flex-col gap-1">
          <label for="picked-note" class="text-xs text-secondary">
            Пометка (подъезд, домофон, ориентир)
          </label>
          <Input
            id="picked-note"
            v-model="pickedNote"
            size="standard"
            placeholder="3 подъезд, домофон 45"
            clearable
          />
        </div>
      </div>

      <span
        v-if="pickedLat !== null && pickedLng !== null"
        class="text-[11px] font-mono text-secondary tabular-figures"
      >
        {{ pickedLat }}, {{ pickedLng }}
      </span>
    </div>

    <template #actions>
      <Button type="quiet" size="md" @click="close">Отмена</Button>
      <Button type="colored" size="md" @click="confirm">Сохранить</Button>
    </template>
  </NewModal>
</template>
