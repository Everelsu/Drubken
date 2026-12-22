<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowDownUp,
  Check,
  ExternalLink,
  MessageSquare,
  Minus,
  Plus,
  ThumbsUp,
  Trash2,
} from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import IconButton from '@/shared/ui/IconButton.vue'
import SlidingTabs from '@/shared/ui/SlidingTabs.vue'
import StoreBadge from '@/shared/ui/StoreBadge.vue'
import {
  STORES,
  STORE_ORDER,
  type ItemRecord,
  type ItemStatus,
  type ItemUnit,
  type ParticipantRecord,
  type StoreId,
} from '@/shared/types/party'
import { formatItemTime, formatRub } from '@/shared/utils/format'
import { calcItemLineTotal, type SplitSummary } from '@/shared/utils/bill-split'

const props = defineProps<{
  items: ItemRecord[]
  participants: ParticipantRecord[]
  currentParticipantId: string | null
  summary: SplitSummary
}>()

const emit = defineEmits<{
  updateItem: [
    itemId: string,
    patch: {
      quantity?: number
      unit?: ItemUnit
      price?: number
      status?: ItemStatus
      purchased?: boolean
      paidBy?: string | null
      note?: string
    },
  ]
  voteItem: [itemId: string]
  deleteItem: [itemId: string]
  openProfile: [participant: ParticipantRecord]
}>()

const selectedStore = ref<'all' | StoreId>('all')
const selectedAuthor = ref<'all' | string>('all')
const timeOrder = ref<'newest' | 'oldest'>('newest')
const hidePurchased = ref(false)
const editingPriceId = ref<string | null>(null)
const editingPriceVal = ref<string>('')
const editingQtyId = ref<string | null>(null)
const editingQtyVal = ref<string>('')
const editingNoteId = ref<string | null>(null)
const editingNoteVal = ref<string>('')

const storeTabs = computed<Array<'all' | StoreId>>(() => ['all', ...STORE_ORDER])
const activeStoreIndex = computed(() => storeTabs.value.indexOf(selectedStore.value))

const authorTabs = computed<Array<'all' | string>>(() => [
  'all',
  ...props.participants.map((p) => p.id),
])
const activeAuthorIndex = computed(() => authorTabs.value.indexOf(selectedAuthor.value))

const participantMap = computed(() => {
  const map = new Map<string, ParticipantRecord>()
  for (const p of props.participants) {
    map.set(p.id, p)
  }
  return map
})

const proposedItems = computed(() =>
  props.items
    .filter((i) => i.status === 'proposed')
    .sort((a, b) => b.votes.length - a.votes.length),
)

const approvedItems = computed(() => props.items.filter((i) => i.status !== 'proposed'))

const filteredItems = computed(() => {
  let list = approvedItems.value
  if (selectedStore.value !== 'all') {
    list = list.filter((i) => i.store === selectedStore.value)
  }
  if (selectedAuthor.value !== 'all') {
    list = list.filter((i) => i.addedBy === selectedAuthor.value)
  }
  if (hidePurchased.value) {
    list = list.filter((i) => !i.purchased)
  }

  return [...list].sort((a, b) => {
    const pDiff = Number(a.purchased) - Number(b.purchased)
    if (pDiff !== 0) return pDiff
    return timeOrder.value === 'newest'
      ? b.createdAt.localeCompare(a.createdAt)
      : a.createdAt.localeCompare(b.createdAt)
  })
})

const filteredTotal = computed(() =>
  filteredItems.value.reduce((acc, item) => acc + calcItemLineTotal(item), 0),
)

const filteredPurchasedCount = computed(
  () => filteredItems.value.filter((i) => i.purchased).length,
)

function togglePurchased(item: ItemRecord) {
  const nextPurchased = !item.purchased
  const nextPaidBy = nextPurchased
    ? item.paidBy ?? props.currentParticipantId ?? null
    : null
  emit('updateItem', item.id, { purchased: nextPurchased, paidBy: nextPaidBy })
}

function stepForUnit(unit: ItemUnit): number {
  if (unit === 'кг' || unit === 'л') return 0.5
  if (unit === 'г' || unit === 'мл') return 100
  return 1
}

function minForUnit(unit: ItemUnit): number {
  if (unit === 'кг' || unit === 'л') return 0.5
  if (unit === 'г' || unit === 'мл') return 100
  return 1
}

function changeQty(item: ItemRecord, direction: 1 | -1) {
  const step = stepForUnit(item.unit || 'шт')
  const min = minForUnit(item.unit || 'шт')
  const next = Math.round((item.quantity + direction * step) * 100) / 100
  if (next < min) return
  emit('updateItem', item.id, { quantity: next })
}

function startQtyEdit(item: ItemRecord) {
  editingQtyId.value = item.id
  editingQtyVal.value = String(item.quantity)
}

function commitQtyEdit(item: ItemRecord) {
  if (editingQtyId.value !== item.id) return
  editingQtyId.value = null
  const unit = item.unit || 'шт'
  const raw = Number(String(editingQtyVal.value).replace(',', '.'))
  if (!Number.isFinite(raw) || raw <= 0) return
  const next =
    unit === 'кг' || unit === 'л'
      ? Math.max(0.1, Math.round(raw * 100) / 100)
      : Math.max(1, Math.round(raw))
  if (next !== item.quantity) {
    emit('updateItem', item.id, { quantity: next })
  }
}

function unitPriceSuffix(unit: ItemUnit): string {
  if (unit === 'кг') return '₽/кг'
  if (unit === 'л') return '₽/л'
  if (unit === 'шт') return '₽/шт'
  return '₽'
}

function startNoteEdit(item: ItemRecord) {
  editingNoteId.value = item.id
  editingNoteVal.value = item.note || ''
}

function commitNoteEdit(item: ItemRecord) {
  if (editingNoteId.value !== item.id) return
  editingNoteId.value = null
  const trimmed = editingNoteVal.value.trim()
  if (trimmed !== (item.note || '')) {
    emit('updateItem', item.id, { note: trimmed })
  }
}

function startPriceEdit(item: ItemRecord) {
  editingPriceId.value = item.id
  editingPriceVal.value = item.price > 0 ? String(item.price) : ''
}

function commitPriceEdit(item: ItemRecord) {
  if (editingPriceId.value !== item.id) return
  const parsed = Math.max(0, Math.round(Number(editingPriceVal.value) || 0))
  editingPriceId.value = null
  if (parsed !== item.price) {
    emit('updateItem', item.id, { price: parsed })
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <!-- Proposed items (voting) -->
    <div v-if="proposedItems.length > 0" class="card-surface overflow-hidden">
      <div class="px-4 py-3 sm:px-5 border-b border-surface-4 flex items-center justify-between">
        <span class="text-xs font-medium text-contrast">Предложения — голосуем</span>
        <span class="font-mono text-xs text-secondary tabular-figures">
          {{ proposedItems.length }}
        </span>
      </div>

      <div class="divide-y divide-surface-4">
        <div
          v-for="item in proposedItems"
          :key="item.id"
          class="px-4 py-3 sm:px-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="flex items-start gap-3 min-w-0 flex-1">
            <img
              v-if="item.imageUrl"
              :src="item.imageUrl"
              :alt="item.title"
              loading="lazy"
              class="h-10 w-10 rounded-md object-contain bg-white/95 border border-surface-4 p-0.5 shrink-0"
              @error="($event.target as HTMLImageElement).style.display = 'none'"
            />

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2">
                <a
                  v-if="item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-sm font-medium text-contrast hover:underline inline-flex items-center gap-1 break-words"
                >
                  <span>{{ item.title }}</span>
                  <ExternalLink class="h-3.5 w-3.5 text-secondary shrink-0" :stroke-width="1.5" aria-hidden="true" />
                </a>
                <span v-else class="text-sm font-medium text-contrast break-words">
                  {{ item.title }}
                </span>
              </div>

              <div class="mt-1 flex flex-wrap items-center gap-x-2.5 text-xs text-secondary">
                <StoreBadge :store="item.store" compact />
                <span v-if="participantMap.get(item.addedBy)">
                  предложил {{ participantMap.get(item.addedBy)!.name }}
                </span>
                <span v-if="item.price > 0" class="font-mono text-primary tabular-figures">
                  {{ formatRub(calcItemLineTotal(item)) }}
                </span>
                <span v-if="item.createdAt">{{ formatItemTime(item.createdAt) }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <Button
              :type="currentParticipantId && item.votes.includes(currentParticipantId) ? 'colored' : 'base'"
              size="sm"
              @click="emit('voteItem', item.id)"
            >
              <ThumbsUp class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
              <span class="font-mono tabular-figures">{{ item.votes.length }}</span>
            </Button>

            <Button
              type="base"
              size="sm"
              @click="emit('updateItem', item.id, { status: 'approved' })"
            >
              В список
            </Button>

            <IconButton
              type="quiet"
              color="red"
              size="sm"
              label="Удалить предложение"
              @click="emit('deleteItem', item.id)"
            >
              <Trash2 class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>
    </div>

    <!-- Unified Shopping List Card (Noctrinth sliding filter toolbar + receipt list + footer) -->
    <div class="card-surface overflow-hidden">
      <!-- Toolbar inside card: no scattered rows -->
      <div class="border-b border-surface-4 bg-surface-1/40 divide-y divide-surface-4">
        <!-- Row 1: Store sliding tabs -->
        <div class="px-3 py-2.5 sm:px-4 flex items-center justify-between gap-2.5">
          <SlidingTabs :active-index="activeStoreIndex" size="sm" color="brand" class="max-w-full">
            <template #default="{ tabClass }">
              <button
                type="button"
                data-tab
                :aria-pressed="selectedStore === 'all'"
                :class="tabClass(0)"
                @click="selectedStore = 'all'"
              >
                <span>Все</span>
                <span class="font-mono text-[11px] opacity-75 tabular-figures">
                  {{ approvedItems.length }}
                </span>
              </button>

              <button
                v-for="(storeId, idx) in STORE_ORDER"
                :key="storeId"
                type="button"
                data-tab
                :aria-pressed="selectedStore === storeId"
                :class="tabClass(idx + 1)"
                @click="selectedStore = storeId"
              >
                <span class="h-1.5 w-1.5 rounded-full shrink-0" :class="STORES[storeId].dotClass" aria-hidden="true" />
                <span>{{ STORES[storeId].shortName }}</span>
                <span class="font-mono text-[11px] opacity-75 tabular-figures">
                  {{ summary.byStore[storeId].count }}
                </span>
              </button>
            </template>
          </SlidingTabs>
        </div>

        <!-- Row 2: Author sliding tabs + sort + hide purchased -->
        <div class="px-3 py-2 sm:px-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <SlidingTabs
            v-if="participants.length > 1"
            :active-index="activeAuthorIndex"
            size="xs"
            color="neutral"
            class="max-w-full"
          >
            <template #default="{ tabClass }">
              <button
                type="button"
                data-tab
                :class="tabClass(0)"
                @click="selectedAuthor = 'all'"
              >
                Все авторы
              </button>
              <button
                v-for="(p, idx) in participants"
                :key="p.id"
                type="button"
                data-tab
                :class="tabClass(idx + 1)"
                @click="selectedAuthor = p.id"
              >
                {{ p.name }}
              </button>
            </template>
          </SlidingTabs>

          <div class="flex items-center gap-1.5 sm:ml-auto overflow-x-auto no-scrollbar">
            <button
              type="button"
              class="h-7 px-2.5 rounded-lg border text-[11px] font-medium shrink-0 whitespace-nowrap transition-colors duration-150"
              :class="
                hidePurchased
                  ? 'border-green/40 bg-green/10 text-green'
                  : 'border-surface-4 bg-surface-2 text-secondary hover:text-contrast'
              "
              @click="hidePurchased = !hidePurchased"
            >
              {{ hidePurchased ? 'Скрыты купленные' : 'Скрыть купленные' }}
            </button>

            <button
              type="button"
              class="h-7 px-2.5 rounded-lg border border-surface-4 bg-surface-2 hover:bg-surface-3 text-[11px] text-primary hover:text-contrast inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors duration-150"
              @click="timeOrder = timeOrder === 'newest' ? 'oldest' : 'newest'"
            >
              <ArrowDownUp class="h-3 w-3 text-secondary" :stroke-width="1.5" aria-hidden="true" />
              <span>{{ timeOrder === 'newest' ? 'Сначала новые' : 'Сначала старые' }}</span>
            </button>
          </div>
        </div>
      </div>

      <div v-if="filteredItems.length === 0" class="px-5 py-10 text-center text-sm text-secondary">
        {{ hidePurchased ? 'Все позиции уже куплены' : 'Список пуст — добавь товары через расширение или форму выше' }}
      </div>

      <template v-else>
        <div class="divide-y divide-surface-4">
          <div
            v-for="item in filteredItems"
            :key="item.id"
            class="px-3.5 py-3.5 sm:px-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between transition-colors duration-150"
            :class="item.purchased ? 'opacity-60' : 'hover:bg-surface-3/40'"
          >
            <!-- Left: Noctrinth-style circular check button + info -->
            <div class="flex items-start gap-3 min-w-0 flex-1">
              <button
                type="button"
                role="checkbox"
                :aria-checked="item.purchased"
                :aria-label="item.purchased ? 'Снять отметку куплено' : 'Отметить как куплено'"
                class="mt-0.5 size-5 rounded-full border flex items-center justify-center shrink-0 transition-all duration-150 active:scale-90"
                :class="
                  item.purchased
                    ? 'bg-green border-green text-[#0b1f14]'
                    : 'bg-checkbox-bg border-surface-5 hover:border-contrast'
                "
                @click="togglePurchased(item)"
              >
                <Check v-if="item.purchased" class="h-3 w-3" :stroke-width="2.75" aria-hidden="true" />
              </button>

              <img
                v-if="item.imageUrl"
                :src="item.imageUrl"
                :alt="item.title"
                loading="lazy"
                class="h-10 w-10 rounded-md object-contain bg-white/95 border border-surface-4 p-0.5 shrink-0"
                @error="($event.target as HTMLImageElement).style.display = 'none'"
              />

              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <a
                    v-if="item.url"
                    :href="item.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-sm font-medium text-contrast hover:underline inline-flex items-center gap-1 break-words"
                    :class="item.purchased ? 'line-through text-secondary' : ''"
                  >
                    <span>{{ item.title }}</span>
                    <ExternalLink class="h-3.5 w-3.5 text-secondary shrink-0" :stroke-width="1.5" aria-hidden="true" />
                  </a>
                  <span
                    v-else
                    class="text-sm font-medium text-contrast break-words"
                    :class="item.purchased ? 'line-through text-secondary' : ''"
                  >
                    {{ item.title }}
                  </span>
                </div>

                <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-secondary">
                  <StoreBadge :store="item.store" compact />
                  <button
                    v-if="participantMap.get(item.addedBy)"
                    type="button"
                    class="hover:text-contrast hover:underline transition-colors duration-150"
                    @click="emit('openProfile', participantMap.get(item.addedBy)!)"
                  >
                    {{ participantMap.get(item.addedBy)!.name }}
                  </button>
                  <span v-if="item.createdAt" class="font-mono tabular-figures">
                    {{ formatItemTime(item.createdAt) }}
                  </span>
                  <button
                    v-if="!item.note && editingNoteId !== item.id"
                    type="button"
                    class="inline-flex items-center gap-1 text-secondary/70 hover:text-contrast transition-colors duration-150"
                    title="Добавить пометку к товару"
                    @click="startNoteEdit(item)"
                  >
                    <MessageSquare class="h-3 w-3" :stroke-width="1.5" aria-hidden="true" />
                    <span>Пометка</span>
                  </button>
                </div>

                <!-- Item note (view or inline edit) -->
                <div v-if="editingNoteId === item.id" class="mt-1.5 flex items-center gap-1.5">
                  <input
                    v-model="editingNoteVal"
                    type="text"
                    maxlength="200"
                    autofocus
                    placeholder="Например: только холодное, по акции от 2 шт..."
                    class="w-full max-w-sm h-7 px-2.5 rounded-md bg-surface-3 border border-surface-5 text-xs text-contrast placeholder:text-secondary focus:outline-none"
                    @blur="commitNoteEdit(item)"
                    @keydown.enter="commitNoteEdit(item)"
                    @keydown.esc="editingNoteId = null"
                  />
                </div>
                <button
                  v-else-if="item.note"
                  type="button"
                  class="mt-1.5 inline-flex items-start gap-1.5 text-left text-xs text-brand/90 hover:text-brand bg-brand/10 border border-brand/20 rounded-md px-2 py-0.5 transition-colors duration-150 max-w-full"
                  title="Изменить пометку"
                  @click="startNoteEdit(item)"
                >
                  <MessageSquare class="h-3 w-3 mt-0.5 shrink-0" :stroke-width="1.5" aria-hidden="true" />
                  <span class="break-words">{{ item.note }}</span>
                </button>
              </div>
            </div>

            <!-- Right: qty, price, delete (single aligned row on mobile) -->
            <div class="flex items-center justify-between sm:justify-end gap-2.5 pl-7 sm:pl-0 shrink-0">
              <!-- Qty (click number to type from keyboard, +/- instant) -->
              <div class="inline-flex items-center rounded-lg border border-surface-4 bg-surface-3 h-8">
                <button
                  type="button"
                  aria-label="Уменьшить количество"
                  class="h-8 w-7 flex items-center justify-center text-secondary hover:text-contrast active:scale-90 disabled:opacity-35 select-none transition-transform duration-75"
                  :disabled="item.quantity <= minForUnit(item.unit || 'шт')"
                  @click="changeQty(item, -1)"
                >
                  <Minus class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                </button>
                <input
                  v-if="editingQtyId === item.id"
                  v-model="editingQtyVal"
                  type="text"
                  inputmode="decimal"
                  autofocus
                  class="w-16 h-7 px-1 bg-surface-2 rounded text-contrast font-mono text-xs text-center tabular-figures focus:outline-none"
                  @focus="($event.target as HTMLInputElement)?.select()"
                  @blur="commitQtyEdit(item)"
                  @keydown.enter="commitQtyEdit(item)"
                  @keydown.esc="editingQtyId = null"
                />
                <button
                  v-else
                  type="button"
                  class="px-1.5 h-8 font-mono text-xs text-contrast tabular-figures min-w-[3.5rem] text-center hover:bg-surface-4/50 transition-colors"
                  title="Нажми, чтобы ввести количество с клавиатуры"
                  @click="startQtyEdit(item)"
                >
                  {{ item.quantity }} {{ item.unit || 'шт' }}
                </button>
                <button
                  type="button"
                  aria-label="Увеличить количество"
                  class="h-8 w-7 flex items-center justify-center text-secondary hover:text-contrast active:scale-90 select-none transition-transform duration-75"
                  @click="changeQty(item, 1)"
                >
                  <Plus class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                </button>
              </div>

              <!-- Price: total + separate editable unit price -->
              <div class="min-w-[6.5rem] text-right">
                <div
                  v-if="editingPriceId === item.id"
                  class="inline-flex items-center gap-1 rounded-lg bg-surface-3 border border-surface-5 px-2 h-8"
                >
                  <input
                    v-model="editingPriceVal"
                    type="text"
                    inputmode="decimal"
                    autofocus
                    class="w-16 bg-transparent text-contrast font-mono text-xs text-right tabular-figures focus:outline-none"
                    @focus="($event.target as HTMLInputElement)?.select()"
                    @blur="commitPriceEdit(item)"
                    @keydown.enter="commitPriceEdit(item)"
                    @keydown.esc="editingPriceId = null"
                  />
                  <span class="text-[10px] font-mono text-secondary shrink-0">
                    {{ unitPriceSuffix(item.unit || 'шт') }}
                  </span>
                </div>
                <button
                  v-else
                  type="button"
                  class="px-2 py-0.5 rounded-lg hover:bg-surface-3 font-mono tabular-figures transition-colors duration-150 inline-flex flex-col items-end leading-tight"
                  :class="item.price > 0 ? 'text-contrast' : 'text-secondary'"
                  :title="`Изменить цену (${unitPriceSuffix(item.unit || 'шт')})`"
                  @click="startPriceEdit(item)"
                >
                  <span class="text-xs font-medium">
                    {{ item.price > 0 ? formatRub(calcItemLineTotal(item)) : 'Цена' }}
                  </span>
                  <span
                    v-if="item.price > 0 && (item.unit === 'шт' || item.unit === 'кг' || item.unit === 'л')"
                    class="text-[10px] text-secondary"
                  >
                    {{ formatRub(item.price) }}/{{ item.unit || 'шт' }}
                  </span>
                </button>
              </div>

              <IconButton
                type="quiet"
                color="red"
                size="sm"
                label="Удалить позицию"
                @click="emit('deleteItem', item.id)"
              >
                <Trash2 class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              </IconButton>
            </div>
          </div>
        </div>

        <!-- Signature receipt total footer -->
        <div class="receipt-divider px-4 py-3.5 sm:px-5 bg-surface-1/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="text-secondary tabular-figures">
            Куплено {{ filteredPurchasedCount }} из {{ filteredItems.length }}
          </span>
          <div class="flex items-baseline gap-2">
            <span class="text-secondary">Итого</span>
            <span class="font-mono text-base font-medium text-contrast tabular-figures">
              {{ formatRub(filteredTotal) }}
            </span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
