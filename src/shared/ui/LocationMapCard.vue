<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import { ExternalLink, MapPin } from 'lucide-vue-next'
import { buildMapLinks } from '@/shared/utils/maps'

const props = defineProps<{
  location: string
  locationNote: string
  lat: number | null
  lng: number | null
}>()

const emit = defineEmits<{
  edit: []
}>()

const showMap = ref(false)
const miniMapEl = ref<HTMLElement | null>(null)
let map: L.Map | null = null

const hasCoords = computed(
  () =>
    typeof props.lat === 'number' &&
    typeof props.lng === 'number' &&
    Number.isFinite(props.lat) &&
    Number.isFinite(props.lng),
)

const links = computed(() => buildMapLinks(props.location, props.lat, props.lng))

const pinIcon = L.divIcon({
  className: 'drubken-map-pin',
  html: '<div class="drubken-pin-dot"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
})

function destroyMap() {
  if (map) {
    map.remove()
    map = null
  }
}

function mountMiniMap() {
  destroyMap()
  if (!miniMapEl.value || !hasCoords.value || props.lat === null || props.lng === null) return

  map = L.map(miniMapEl.value, {
    center: [props.lat, props.lng],
    zoom: 16,
    zoomControl: true,
    attributionControl: false,
  })

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
  }).addTo(map)

  L.marker([props.lat, props.lng], { icon: pinIcon }).addTo(map)
  setTimeout(() => map?.invalidateSize(), 80)
}

watch(showMap, (visible) => {
  if (visible) {
    nextTick(mountMiniMap)
  } else {
    destroyMap()
  }
})

watch(
  () => [props.lat, props.lng],
  () => {
    if (showMap.value) {
      nextTick(mountMiniMap)
    }
  },
)

onBeforeUnmount(destroyMap)
</script>

<template>
  <div v-if="location || locationNote || hasCoords" class="card-surface p-4 flex flex-col gap-3">
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="flex items-start gap-2 min-w-0">
        <MapPin class="h-4 w-4 text-secondary shrink-0 mt-0.5" :stroke-width="1.5" aria-hidden="true" />
        <div class="min-w-0">
          <p class="text-sm text-contrast break-words">
            {{ location || `${lat?.toFixed(5)}, ${lng?.toFixed(5)}` }}
          </p>
          <p v-if="locationNote" class="mt-0.5 text-xs text-secondary break-words">
            {{ locationNote }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap text-xs shrink-0 pb-0.5 sm:pb-0">
        <a
          v-for="link in links"
          :key="link.id"
          :href="link.href"
          :target="link.external ? '_blank' : undefined"
          :rel="link.external ? 'noopener noreferrer' : undefined"
          class="h-8 px-2.5 rounded-lg border border-surface-4 bg-surface-3 hover:border-surface-5 text-primary hover:text-contrast inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors duration-150"
        >
          <span>{{ link.label }}</span>
          <ExternalLink class="h-3 w-3 text-secondary" :stroke-width="1.5" aria-hidden="true" />
        </a>

        <button
          v-if="hasCoords"
          type="button"
          class="h-8 px-2.5 rounded-lg border border-surface-4 hover:bg-surface-3 text-secondary hover:text-contrast shrink-0 whitespace-nowrap transition-colors duration-150"
          @click="showMap = !showMap"
        >
          {{ showMap ? 'Скрыть' : 'Карта' }}
        </button>

        <button
          type="button"
          class="h-8 px-2 rounded-lg text-secondary hover:text-contrast transition-colors duration-150"
          @click="emit('edit')"
        >
          Изменить
        </button>
      </div>
    </div>

    <div
      v-if="showMap && hasCoords"
      ref="miniMapEl"
      class="drubken-map h-52 sm:h-60 w-full rounded-lg border border-surface-4 overflow-hidden bg-surface-1"
    />
  </div>
</template>
