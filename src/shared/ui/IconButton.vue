<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { ButtonColor, ButtonSize, ButtonVisualType } from './Button.vue'

const props = withDefaults(
  defineProps<{
    label: string
    type?: ButtonVisualType
    color?: ButtonColor
    size?: ButtonSize
    disabled?: boolean
    loading?: boolean
  }>(),
  {
    type: 'quiet',
    color: 'brand',
    size: 'md',
    disabled: false,
    loading: false,
  },
)

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-9 w-9 rounded-lg',
  lg: 'h-10 w-10 rounded-lg',
}

const variantClasses = computed(() => {
  if (props.type === 'outlined') {
    return 'bg-transparent text-primary border-surface-4 hover:bg-surface-3 hover:text-contrast'
  }
  if (props.type === 'quiet') {
    if (props.color === 'red') {
      return 'bg-transparent text-secondary border-transparent hover:bg-red-highlight hover:text-red'
    }
    return 'bg-transparent text-secondary border-transparent hover:bg-surface-3 hover:text-contrast'
  }
  return 'bg-surface-3 text-primary border-surface-4 hover:border-surface-5 hover:text-contrast'
})
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    :title="label"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
    class="inline-flex items-center justify-center border transition-[background-color,border-color,color,transform] duration-150 ease-ui shrink-0 active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed"
    :class="[sizeClasses[size], variantClasses]"
  >
    <Loader2 v-if="loading" class="h-4 w-4 animate-spin" :stroke-width="1.5" aria-hidden="true" />
    <slot v-else />
  </button>
</template>
