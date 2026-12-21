<script setup lang="ts">
import { STORES, type StoreId } from '@/shared/types/party'

withDefaults(
  defineProps<{
    store: StoreId
    compact?: boolean
  }>(),
  {
    compact: false,
  },
)
</script>

<template>
  <span class="inline-flex items-center gap-1.5 text-xs text-primary whitespace-nowrap">
    <span class="h-1.5 w-1.5 rounded-full shrink-0" :class="STORES[store].dotClass" aria-hidden="true" />
    <span>{{ compact ? STORES[store].shortName : STORES[store].name }}</span>
  </span>
</template>
