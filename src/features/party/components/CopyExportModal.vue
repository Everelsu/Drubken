<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy } from 'lucide-vue-next'
import NewModal from '@/shared/ui/NewModal.vue'
import Button from '@/shared/ui/Button.vue'
import type { ItemRecord } from '@/shared/types/party'
import {
  buildChatSummaryText,
  buildItemsOnlyText,
  buildItemsWithPricesText,
  buildTransfersOnlyText,
  type SplitSummary,
} from '@/shared/utils/bill-split'
import { copyToClipboard } from '@/shared/utils/format'

type CopyKind = 'link' | 'code' | 'items' | 'unpurchased' | 'prices' | 'transfers' | 'full'

const props = defineProps<{
  code: string
  partyTitle: string
  location: string
  locationNote: string
  shareUrl: string
  items: ItemRecord[]
  summary: SplitSummary
}>()

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const selected = ref<CopyKind>('items')
const copiedKey = ref<CopyKind | null>(null)

const OPTIONS: Array<{ id: CopyKind; label: string; desc: string }> = [
  { id: 'items', label: 'Только позиции', desc: 'По магазинам и штукам, без цен' },
  { id: 'unpurchased', label: 'Осталось купить', desc: 'Только непокупленные позиции' },
  { id: 'prices', label: 'Позиции и цены', desc: 'Список с ценами и суммами по магазинам' },
  { id: 'transfers', label: 'Только расчёт', desc: 'Кто кому сколько переводит + СБП' },
  { id: 'full', label: 'Полный отчёт', desc: 'Место, итоги, переводы и ссылка' },
  { id: 'code', label: 'Код комнаты', desc: 'Короткий 6-значный код' },
  { id: 'link', label: 'Ссылка на комнату', desc: 'Прямая ссылка для чата' },
]

const previewText = computed(() => {
  switch (selected.value) {
    case 'code':
      return props.code
    case 'link':
      return props.shareUrl
    case 'items':
      return buildItemsOnlyText(props.partyTitle, props.items, false)
    case 'unpurchased':
      return buildItemsOnlyText(props.partyTitle, props.items, true)
    case 'prices':
      return buildItemsWithPricesText(props.partyTitle, props.items, props.summary)
    case 'transfers':
      return buildTransfersOnlyText(props.partyTitle, props.summary)
    case 'full':
      return buildChatSummaryText(props.partyTitle, props.shareUrl, props.summary, {
        location: props.location,
        locationNote: props.locationNote,
        items: props.items,
      })
  }
})

function open(initial: CopyKind = 'items') {
  selected.value = initial
  copiedKey.value = null
  modalRef.value?.show()
}

async function copySelected() {
  const ok = await copyToClipboard(previewText.value)
  if (ok) {
    copiedKey.value = selected.value
    setTimeout(() => {
      copiedKey.value = null
    }, 1800)
  }
}

defineExpose({ open })
</script>

<template>
  <NewModal ref="modalRef" header="Скопировать в чат" max-width="32rem">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        <button
          v-for="opt in OPTIONS"
          :key="opt.id"
          type="button"
          class="px-3 py-2 rounded-lg border text-left transition-colors duration-150"
          :class="
            selected === opt.id
              ? 'bg-surface-3 border-surface-5 text-contrast'
              : 'bg-transparent border-surface-4 text-primary hover:bg-surface-3/50'
          "
          @click="selected = opt.id"
        >
          <div class="text-xs font-medium">{{ opt.label }}</div>
        </button>
      </div>

      <pre
        class="m-0 p-3.5 rounded-lg border border-surface-4 bg-surface-1 text-xs font-mono text-contrast whitespace-pre-wrap break-words max-h-60 overflow-y-auto leading-relaxed"
      >{{ previewText }}</pre>
    </div>

    <template #actions>
      <Button type="quiet" size="md" @click="modalRef?.hide()">Закрыть</Button>
      <Button type="colored" size="md" @click="copySelected">
        <Check v-if="copiedKey === selected" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        <Copy v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        {{ copiedKey === selected ? 'Скопировано' : 'Скопировать' }}
      </Button>
    </template>
  </NewModal>
</template>
