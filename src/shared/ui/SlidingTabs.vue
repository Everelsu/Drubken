<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, onUpdated, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    activeIndex: number
    size?: 'xs' | 'sm' | 'md'
    color?: 'brand' | 'neutral'
    fullWidth?: boolean
  }>(),
  {
    size: 'sm',
    color: 'neutral',
    fullWidth: false,
  },
)

const SLIDE_DURATION_MS = 200
const STAGGER_DELAY_MS = 90

const containerSizeClasses: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-8 gap-0.5 rounded-lg p-[2px]',
  sm: 'h-9 gap-0.5 rounded-[11px] p-[3px]',
  md: 'h-10 gap-1 rounded-xl p-[3px]',
}

const tabSizeClasses: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-[26px] rounded-[6px] px-2.5 text-xs font-medium',
  sm: 'h-[28px] rounded-[8px] px-3 text-xs font-medium',
  md: 'h-[32px] rounded-[9px] px-3.5 text-sm font-medium',
}

const container = ref<HTMLElement | null>(null)
const sliderReady = ref(false)
const transitionsEnabled = ref(false)
const sliding = ref(false)
const slider = ref({ left: 0, top: 0, width: 0, height: 0 })
const sliderDelays = ref({ left: '0ms', width: '0ms' })

let slideEndTimeout: ReturnType<typeof setTimeout> | undefined
let tabsSignature = ''

const sliderStyle = computed(() => ({
  left: `${slider.value.left}px`,
  top: `${slider.value.top}px`,
  width: `${slider.value.width}px`,
  height: `${slider.value.height}px`,
  transitionDelay: transitionsEnabled.value
    ? `${sliderDelays.value.left}, ${sliderDelays.value.width}, 0ms, 0ms`
    : undefined,
}))

function tabClass(index: number) {
  const active = index === props.activeIndex
  return [
    'drubken-tab relative z-[1] inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap border border-transparent bg-transparent no-underline focus-visible:outline-none',
    tabSizeClasses[props.size],
    props.fullWidth ? 'flex-1' : '',
    active
      ? props.color === 'brand'
        ? 'text-brand'
        : 'text-contrast'
      : 'text-secondary hover:text-primary',
    !active && !sliding.value ? 'hover:bg-surface-4/40' : '',
    active && !sliderReady.value ? 'drubken-tab-active' : '',
  ]
}

function tabElements() {
  return Array.from(container.value?.querySelectorAll<HTMLElement>('[data-tab]') ?? [])
}

function getSliderPosition() {
  const parent = container.value
  const tab = tabElements()[props.activeIndex]
  if (!parent || !tab) return null
  return {
    left: tab.offsetLeft,
    top: tab.offsetTop,
    width: tab.offsetWidth,
    height: tab.offsetHeight,
  }
}

function positionSlider(animate = true) {
  const position = getSliderPosition()
  clearTimeout(slideEndTimeout)
  if (!position) {
    sliding.value = false
    return
  }

  if (!sliderReady.value || !animate) {
    sliding.value = false
    transitionsEnabled.value = false
    slider.value = position
    sliderReady.value = true
    void nextTick(() => {
      window.requestAnimationFrame(() => {
        transitionsEnabled.value = true
      })
    })
    return
  }

  const movingLeft = position.left < slider.value.left
  sliderDelays.value = {
    left: movingLeft ? '0ms' : `${STAGGER_DELAY_MS}ms`,
    width: movingLeft ? `${STAGGER_DELAY_MS}ms` : '0ms',
  }
  slider.value = position
  sliding.value = true
  slideEndTimeout = setTimeout(() => {
    sliding.value = false
  }, SLIDE_DURATION_MS + STAGGER_DELAY_MS)
}

function readTabsSignature() {
  return tabElements()
    .map((tab) => `${tab.textContent}:${tab.offsetWidth}`)
    .join('|')
}

let resizeObserver: ResizeObserver | undefined

onMounted(() => {
  tabsSignature = readTabsSignature()
  positionSlider(false)
  if (!container.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => positionSlider(false))
  resizeObserver.observe(container.value)
})

onUpdated(() => {
  const signature = readTabsSignature()
  if (signature === tabsSignature) return
  tabsSignature = signature
  positionSlider(false)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  clearTimeout(slideEndTimeout)
})

watch(
  () => props.activeIndex,
  async () => {
    await nextTick()
    positionSlider()
  },
)
</script>

<template>
  <div
    ref="container"
    class="drubken-tab-frame relative min-w-0 items-center overflow-x-auto no-scrollbar border border-surface-4 bg-surface-1/80"
    :class="[
      containerSizeClasses[size],
      fullWidth ? 'flex w-full' : 'inline-flex w-fit max-w-full',
    ]"
    :data-color="color"
  >
    <slot :tab-class="tabClass" />
    <div
      v-if="sliderReady && activeIndex !== -1"
      class="drubken-tab-active pointer-events-none absolute rounded-[8px] border"
      :class="{ 'drubken-tab-slider-transition': transitionsEnabled }"
      :style="sliderStyle"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.drubken-tab-frame .drubken-tab-active {
  background-color: var(--surface-3);
  border-color: var(--surface-5);
}

.drubken-tab-frame[data-color='brand'] .drubken-tab-active {
  background-color: var(--color-brand-highlight);
  border-color: color-mix(in srgb, var(--color-brand) 35%, transparent);
}

.drubken-tab-slider-transition {
  transition-property: left, width, background-color, border-color;
  transition-duration: 200ms, 200ms, 120ms, 120ms;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}

.drubken-tab {
  transition: color 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease;
}
</style>
