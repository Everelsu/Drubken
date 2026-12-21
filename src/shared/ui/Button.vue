<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'

export type ButtonVisualType = 'base' | 'colored' | 'outlined' | 'quiet'
export type ButtonColor = 'brand' | 'red' | 'green'
export type ButtonSize = 'sm' | 'md' | 'lg'

const props = withDefaults(
  defineProps<{
    type?: ButtonVisualType
    color?: ButtonColor
    size?: ButtonSize
    nativeType?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    loading?: boolean
    active?: boolean
  }>(),
  {
    type: 'base',
    color: 'brand',
    size: 'md',
    nativeType: 'button',
    disabled: false,
    loading: false,
    active: false,
  },
)

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-3.5 text-sm rounded-lg gap-2',
  lg: 'h-10 px-4 text-sm rounded-lg gap-2',
}

const classes = computed(() => {
  const base =
    'inline-flex items-center justify-center font-medium border transition-[background-color,border-color,color,transform] duration-150 ease-ui select-none active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 whitespace-nowrap'

  if (props.type === 'colored') {
    if (props.color === 'red') {
      return [base, sizeClasses[props.size], 'bg-red text-white border-transparent hover:opacity-90']
    }
    if (props.color === 'green') {
      return [
        base,
        sizeClasses[props.size],
        'bg-green text-[#0b1f14] border-transparent hover:opacity-90',
      ]
    }
    // Primary CTA: off-white on dark, dark ink on light (per unslop tokens)
    return [
      base,
      sizeClasses[props.size],
      'bg-cta-bg text-cta-text border-transparent hover:bg-cta-hover',
    ]
  }

  if (props.type === 'outlined') {
    return [
      base,
      sizeClasses[props.size],
      'bg-transparent text-contrast border-surface-5 hover:bg-surface-3',
    ]
  }

  if (props.type === 'quiet') {
    if (props.active) {
      return [
        base,
        sizeClasses[props.size],
        'bg-surface-3 text-contrast border-surface-5',
      ]
    }
    if (props.color === 'red') {
      return [
        base,
        sizeClasses[props.size],
        'bg-transparent text-red border-transparent hover:bg-red-highlight',
      ]
    }
    return [
      base,
      sizeClasses[props.size],
      'bg-transparent text-primary border-transparent hover:bg-surface-3 hover:text-contrast',
    ]
  }

  return [
    base,
    sizeClasses[props.size],
    'bg-surface-3 text-contrast border-surface-4 hover:border-surface-5',
  ]
})
</script>

<template>
  <button
    :type="nativeType"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
    :class="classes"
    :style="type === 'base' ? { boxShadow: 'var(--inset-highlight)' } : undefined"
  >
    <Loader2 v-if="loading" class="h-4 w-4 animate-spin shrink-0" :stroke-width="1.5" aria-hidden="true" />
    <slot />
  </button>
</template>
