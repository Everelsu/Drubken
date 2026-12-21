<script setup lang="ts">
import { computed, ref } from 'vue'
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-vue-next'
import NewModal from './NewModal.vue'
import Button from './Button.vue'
import IconButton from './IconButton.vue'

const props = withDefaults(
  defineProps<{
    shape?: 'square' | 'circle'
    outputSize?: number
    header?: string
  }>(),
  {
    shape: 'square',
    outputSize: 320,
    header: 'Обрезать фото',
  },
)

const emit = defineEmits<{
  crop: [dataUrl: string]
}>()

const VIEWPORT = 280

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const imgSrc = ref('')
const natW = ref(0)
const natH = ref(0)
const zoom = ref(1)
const rotation = ref(0) // 0, 90, 180, 270
const offsetX = ref(0)
const offsetY = ref(0)
const dragging = ref(false)
const error = ref('')

let loadedImg: HTMLImageElement | null = null
let dragStartX = 0
let dragStartY = 0
let dragOrigX = 0
let dragOrigY = 0

const effectiveDims = computed(() => {
  const swapped = rotation.value % 180 !== 0
  return {
    w: swapped ? natH.value : natW.value,
    h: swapped ? natW.value : natH.value,
  }
})

// Base scale so the image covers the 280x280 viewport at zoom=1
const baseScale = computed(() => {
  const { w, h } = effectiveDims.value
  if (!w || !h) return 1
  return Math.max(VIEWPORT / w, VIEWPORT / h)
})

function clampOffsets() {
  const { w, h } = effectiveDims.value
  if (!w || !h) return
  const scale = baseScale.value * zoom.value
  const halfOverflowX = Math.max(0, (w * scale - VIEWPORT) / 2)
  const halfOverflowY = Math.max(0, (h * scale - VIEWPORT) / 2)
  offsetX.value = Math.max(-halfOverflowX, Math.min(halfOverflowX, offsetX.value))
  offsetY.value = Math.max(-halfOverflowY, Math.min(halfOverflowY, offsetY.value))
}

const imageStyle = computed(() => {
  const scale = baseScale.value * zoom.value
  return {
    width: `${natW.value}px`,
    height: `${natH.value}px`,
    transform: `translate(-50%, -50%) translate(${offsetX.value}px, ${offsetY.value}px) scale(${scale}) rotate(${rotation.value}deg)`,
  }
})

function open(fileOrUrl: File | string) {
  error.value = ''
  zoom.value = 1
  rotation.value = 0
  offsetX.value = 0
  offsetY.value = 0

  const loadSrc = (src: string) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      loadedImg = img
      natW.value = img.naturalWidth
      natH.value = img.naturalHeight
      imgSrc.value = src
      modalRef.value?.show()
    }
    img.onerror = () => {
      error.value = 'Не удалось открыть картинку'
    }
    img.src = src
  }

  if (typeof fileOrUrl === 'string') {
    loadSrc(fileOrUrl)
    return
  }

  if (!fileOrUrl.type.startsWith('image/')) {
    error.value = 'Выбери файл картинки (JPG, PNG, WebP)'
    return
  }
  const reader = new FileReader()
  reader.onload = () => loadSrc(String(reader.result))
  reader.readAsDataURL(fileOrUrl)
}

function close() {
  modalRef.value?.hide()
}

function onPointerDown(e: PointerEvent) {
  dragging.value = true
  dragStartX = e.clientX
  dragStartY = e.clientY
  dragOrigX = offsetX.value
  dragOrigY = offsetY.value
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  offsetX.value = dragOrigX + (e.clientX - dragStartX)
  offsetY.value = dragOrigY + (e.clientY - dragStartY)
  clampOffsets()
}

function onPointerUp() {
  dragging.value = false
}

function onWheel(e: WheelEvent) {
  e.preventDefault()
  const delta = e.deltaY < 0 ? 0.12 : -0.12
  zoom.value = Math.max(1, Math.min(3.5, Number((zoom.value + delta).toFixed(2))))
  clampOffsets()
}

function onZoomInput(e: Event) {
  zoom.value = Number((e.target as HTMLInputElement).value)
  clampOffsets()
}

function rotate90() {
  rotation.value = (rotation.value + 90) % 360
  clampOffsets()
}

function resetView() {
  zoom.value = 1
  rotation.value = 0
  offsetX.value = 0
  offsetY.value = 0
}

function applyCrop() {
  if (!loadedImg) return
  const out = props.outputSize
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const ratio = out / VIEWPORT
  const scale = baseScale.value * zoom.value * ratio

  ctx.fillStyle = '#1c1a18'
  ctx.fillRect(0, 0, out, out)

  ctx.save()
  ctx.translate(out / 2 + offsetX.value * ratio, out / 2 + offsetY.value * ratio)
  ctx.rotate((rotation.value * Math.PI) / 180)
  ctx.scale(scale, scale)
  ctx.drawImage(loadedImg, -natW.value / 2, -natH.value / 2)
  ctx.restore()

  let dataUrl = canvas.toDataURL('image/webp', 0.84)
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.84)
  }
  emit('crop', dataUrl)
  close()
}

defineExpose({ open, close })
</script>

<template>
  <NewModal ref="modalRef" :header="header" max-width="24rem">
    <div class="flex flex-col items-center gap-4">
      <!-- Interactive crop viewport -->
      <div
        class="relative overflow-hidden bg-surface-1 border border-surface-5 select-none touch-none"
        :class="[
          shape === 'circle' ? 'rounded-full' : 'rounded-xl',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        ]"
        :style="{ width: `${VIEWPORT}px`, height: `${VIEWPORT}px` }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @wheel="onWheel"
      >
        <img
          v-if="imgSrc"
          :src="imgSrc"
          alt="Предпросмотр обрезки"
          draggable="false"
          class="absolute left-1/2 top-1/2 max-w-none pointer-events-none select-none"
          :style="imageStyle"
        />

        <!-- Noctrinth-style selection frame & rule-of-thirds grid -->
        <div
          class="pointer-events-none absolute inset-0 border-2 border-brand/80"
          :class="shape === 'circle' ? 'rounded-full' : 'rounded-xl'"
        />
        <div
          v-if="shape === 'square'"
          class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35"
        >
          <span class="border-r border-b border-white/40" />
          <span class="border-r border-b border-white/40" />
          <span class="border-b border-white/40" />
          <span class="border-r border-b border-white/40" />
          <span class="border-r border-b border-white/40" />
          <span class="border-b border-white/40" />
          <span class="border-r border-white/40" />
          <span class="border-r border-white/40" />
          <span />
        </div>
      </div>

      <!-- Zoom & Rotate controls -->
      <div class="w-full flex items-center gap-2">
        <IconButton
          type="quiet"
          size="sm"
          label="Уменьшить"
          @click="zoom = Math.max(1, Number((zoom - 0.2).toFixed(2))); clampOffsets()"
        >
          <ZoomOut class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        </IconButton>

        <input
          type="range"
          min="1"
          max="3.5"
          step="0.05"
          :value="zoom"
          aria-label="Масштаб"
          class="flex-1 accent-[var(--color-brand)] cursor-pointer"
          @input="onZoomInput"
        />

        <IconButton
          type="quiet"
          size="sm"
          label="Увеличить"
          @click="zoom = Math.min(3.5, Number((zoom + 0.2).toFixed(2))); clampOffsets()"
        >
          <ZoomIn class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        </IconButton>

        <IconButton type="base" size="sm" label="Повернуть на 90°" @click="rotate90">
          <RotateCw class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        </IconButton>
      </div>

      <p class="text-[11px] text-secondary">
        Перетаскивай фото и крути колёсико или ползунок для масштаба
      </p>
      <p v-if="error" class="text-xs text-red">{{ error }}</p>
    </div>

    <template #actions>
      <Button type="quiet" size="md" @click="resetView">Сбросить</Button>
      <Button type="quiet" size="md" @click="close">Отмена</Button>
      <Button type="colored" size="md" @click="applyCrop">Применить</Button>
    </template>
  </NewModal>
</template>
