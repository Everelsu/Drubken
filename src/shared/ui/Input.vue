<script setup lang="ts">
import { computed, ref, useAttrs } from 'vue'
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'

export type InputAppearance = 'surface' | 'button' | 'transparent'
export type InputSize = 'small' | 'standard' | 'medium'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string | number | undefined
    appearance?: InputAppearance
    size?: InputSize
    type?: string
    clearable?: boolean
    clearLabel?: string
    error?: boolean
    disabled?: boolean
    readonly?: boolean
    suffix?: string
    wrapperClass?: string
  }>(),
  {
    appearance: 'surface',
    size: 'standard',
    type: 'text',
    clearable: false,
    clearLabel: 'Очистить',
    error: false,
    disabled: false,
    readonly: false,
    suffix: '',
    wrapperClass: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string | number | undefined]
  clear: []
}>()

const attrs = useAttrs()
const inputEl = ref<HTMLInputElement | null>(null)

const sizeClasses: Record<InputSize, string> = {
  small: 'h-8 text-xs rounded-lg px-2.5 gap-1.5',
  standard: 'h-9 text-sm rounded-lg px-3 gap-2',
  medium: 'h-10 text-sm rounded-lg px-3 gap-2',
}

const appearanceClasses = computed(() => {
  if (props.error) {
    return 'bg-surface-3 border-red'
  }
  if (props.appearance === 'transparent') {
    return 'bg-transparent border-transparent'
  }
  return 'bg-surface-3 border-surface-4 focus-within:border-surface-5'
})

const hasValue = computed(() => {
  if (props.modelValue === undefined || props.modelValue === null) return false
  return String(props.modelValue).length > 0
})

function stepNumber(direction: 1 | -1) {
  if (props.disabled || props.readonly) return
  const step = Number(attrs.step) || 1
  const min = attrs.min !== undefined ? Number(attrs.min) : -Infinity
  const max = attrs.max !== undefined ? Number(attrs.max) : Infinity
  const current =
    props.modelValue !== undefined && props.modelValue !== '' && Number.isFinite(Number(props.modelValue))
      ? Number(props.modelValue)
      : min > -Infinity
        ? min - step
        : 0
  const next = Math.min(max, Math.max(min, Math.round((current + direction * step) * 100) / 100))
  emit('update:modelValue', next)
}

function onWheel(event: WheelEvent) {
  if (props.type !== 'number' || props.disabled || props.readonly) return
  event.preventDefault()
  stepNumber(event.deltaY < 0 ? 1 : -1)
}

function onInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  if (props.type === 'number') {
    emit('update:modelValue', raw === '' ? undefined : Number(raw))
  } else {
    emit('update:modelValue', raw)
  }
}

function handleClear() {
  emit('update:modelValue', props.type === 'number' ? undefined : '')
  emit('clear')
  inputEl.value?.focus()
}

defineExpose({
  focus: () => inputEl.value?.focus(),
})
</script>

<template>
  <div
    class="flex items-center border transition-colors duration-150 ease-ui"
    :class="[
      sizeClasses[size],
      appearanceClasses,
      disabled ? 'opacity-50 cursor-not-allowed' : '',
      wrapperClass,
    ]"
    @wheel="onWheel"
  >
    <span v-if="$slots.leading" class="text-secondary shrink-0 flex items-center" aria-hidden="true">
      <slot name="leading" />
    </span>

    <input
      ref="inputEl"
      v-bind="$attrs"
      :type="type"
      :value="modelValue ?? ''"
      :disabled="disabled"
      :readonly="readonly"
      :aria-invalid="error || undefined"
      class="w-full min-w-0 bg-transparent text-contrast placeholder:text-secondary focus:outline-none disabled:cursor-not-allowed"
      :class="type === 'number' ? 'font-mono tabular-figures' : ''"
      @input="onInput"
    />

    <button
      v-if="clearable && hasValue && !disabled && !readonly"
      type="button"
      :aria-label="clearLabel"
      class="text-secondary hover:text-contrast p-0.5 rounded transition-colors duration-150 shrink-0"
      @click="handleClear"
    >
      <X class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
    </button>

    <span
      v-if="suffix"
      class="text-xs text-secondary select-none shrink-0 font-mono"
      aria-hidden="true"
    >
      {{ suffix }}
    </span>

    <!-- Custom dark stepper for number inputs (replaces ugly white browser arrows) -->
    <div
      v-if="type === 'number' && !disabled && !readonly && !$slots.trailing"
      class="flex flex-col -mr-1 shrink-0"
    >
      <button
        type="button"
        tabindex="-1"
        aria-label="Увеличить"
        class="h-3.5 w-4 flex items-center justify-center text-secondary hover:text-contrast transition-colors"
        @click="stepNumber(1)"
      >
        <ChevronUp class="h-3 w-3" :stroke-width="1.75" aria-hidden="true" />
      </button>
      <button
        type="button"
        tabindex="-1"
        aria-label="Уменьшить"
        class="h-3.5 w-4 flex items-center justify-center text-secondary hover:text-contrast transition-colors"
        @click="stepNumber(-1)"
      >
        <ChevronDown class="h-3 w-3" :stroke-width="1.75" aria-hidden="true" />
      </button>
    </div>

    <span v-if="$slots.trailing" class="shrink-0 flex items-center">
      <slot name="trailing" />
    </span>
  </div>
</template>
