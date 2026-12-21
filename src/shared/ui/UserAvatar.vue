<script setup lang="ts">
import { getInitials } from '@/shared/utils/format'

withDefaults(
  defineProps<{
    name: string
    avatarUrl?: string | null
    color?: string
    size?: 'xs' | 'sm' | 'md' | 'lg'
  }>(),
  {
    avatarUrl: null,
    color: '',
    size: 'sm',
  },
)

const sizeMap = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-6 w-6 text-[11px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-14 w-14 text-base',
}
</script>

<template>
  <span class="relative inline-flex shrink-0" :title="name">
    <img
      v-if="avatarUrl"
      :src="avatarUrl"
      :alt="name"
      class="rounded-full object-cover border border-surface-4"
      :class="sizeMap[size]"
    />
    <span
      v-else
      class="rounded-full flex items-center justify-center font-medium select-none border"
      :class="[
        sizeMap[size],
        color ? 'text-[#151412] border-black/15' : 'text-contrast bg-surface-3 border-surface-5',
      ]"
      :style="color ? { backgroundColor: color } : undefined"
    >
      {{ getInitials(name) }}
    </span>
  </span>
</template>
