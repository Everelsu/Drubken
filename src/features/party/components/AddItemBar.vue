<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ExternalLink, ImagePlus, Puzzle, X } from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import Input from '@/shared/ui/Input.vue'
import StoreBadge from '@/shared/ui/StoreBadge.vue'
import ImageCropperModal from '@/shared/ui/ImageCropperModal.vue'
import ExtensionModal from '@/features/extension/ExtensionModal.vue'
import {
  ITEM_UNITS,
  STORES,
  STORE_ORDER,
  type ItemStatus,
  type ItemUnit,
  type ParticipantRecord,
  type RecentCatalogItem,
  type SplitMode,
  type StoreId,
} from '@/shared/types/party'
import { api } from '@/shared/utils/api'
import { formatRub } from '@/shared/utils/format'
import { useRoute } from 'vue-router'

defineProps<{
  participants: ParticipantRecord[]
  currentParticipantId: string | null
  submitting?: boolean
}>()

const emit = defineEmits<{
  add: [
    payload: {
      store: StoreId
      title: string
      url: string | null
      imageUrl: string | null
      price: number
      quantity: number
      unit: ItemUnit
      splitMode: SplitMode
      splitMemberIds: string[]
      status: ItemStatus
    },
  ]
}>()

const route = useRoute()
const title = ref('')
const store = ref<StoreId>('kb')
const price = ref<number | undefined>(undefined)
const quantity = ref<number | undefined>(1)
const unit = ref<ItemUnit>('шт')
const imageUrl = ref<string | null>(null)

const qtyStep = computed(() => {
  if (unit.value === 'кг' || unit.value === 'л') return 0.5
  if (unit.value === 'г' || unit.value === 'мл') return 100
  return 1
})

const priceSuffix = computed(() => {
  if (unit.value === 'кг') return '₽/кг'
  if (unit.value === 'л') return '₽/л'
  return '₽'
})

function selectUnit(next: ItemUnit) {
  unit.value = next
  if (next === 'г' || next === 'мл') {
    if (!quantity.value || quantity.value < 50) quantity.value = 500
  } else if (next === 'кг' || next === 'л') {
    if (!quantity.value || quantity.value > 20) quantity.value = 1
  } else {
    if (!quantity.value || quantity.value > 20) quantity.value = 1
    else quantity.value = Math.max(1, Math.round(quantity.value))
  }
}

const formError = ref('')
const recentItems = ref<RecentCatalogItem[]>([])
const photoInputEl = ref<HTMLInputElement | null>(null)
const cropperRef = ref<InstanceType<typeof ImageCropperModal> | null>(null)
const extModalRef = ref<InstanceType<typeof ExtensionModal> | null>(null)

async function loadRecent() {
  try {
    const res = await api.getRecentCatalog()
    recentItems.value = res.items
  } catch {
    // non-critical
  }
}

onMounted(loadRecent)

async function removeRecent(id: number) {
  recentItems.value = recentItems.value.filter((r) => r.id !== id)
  try {
    await api.deleteRecentCatalogItem(id)
  } catch {
    // ignore
  }
}

function applyRecent(item: RecentCatalogItem) {
  store.value = item.store
  title.value = item.title
  imageUrl.value = item.imageUrl
  price.value = item.lastPrice > 0 ? item.lastPrice : undefined
  quantity.value = 1
}

function onPhotoFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  cropperRef.value?.open(file)
}

function handleFormPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        event.preventDefault()
        cropperRef.value?.open(file)
        return
      }
    }
  }
}

function submitWithStatus(status: ItemStatus) {
  if (!title.value.trim()) {
    formError.value = 'Укажи название позиции'
    return
  }
  formError.value = ''

  emit('add', {
    store: store.value,
    title: title.value.trim(),
    url: null,
    imageUrl: imageUrl.value,
    price: Number(price.value) || 0,
    quantity: Number(quantity.value) || (unit.value === 'г' || unit.value === 'мл' ? 100 : 1),
    unit: unit.value,
    splitMode: 'all',
    splitMemberIds: [],
    status,
  })

  title.value = ''
  price.value = undefined
  unit.value = 'шт'
  quantity.value = 1
  imageUrl.value = null
  setTimeout(loadRecent, 300)
}

function handleSubmit() {
  submitWithStatus('approved')
}
</script>

<template>
  <section class="card-surface p-5 flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-medium text-contrast">Добавить позицию</h2>

      <div class="flex flex-wrap items-center gap-3 text-xs text-secondary">
        <a
          v-for="storeId in (['kb', 'bristol', 'pyaterochka'] as StoreId[])"
          :key="storeId"
          :href="STORES[storeId].siteUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 hover:text-contrast transition-colors duration-150"
        >
          <span class="h-1.5 w-1.5 rounded-full" :class="STORES[storeId].dotClass" aria-hidden="true" />
          <span>{{ STORES[storeId].shortName }}</span>
          <ExternalLink class="h-3 w-3 text-secondary" :stroke-width="1.5" aria-hidden="true" />
        </a>
      </div>
    </div>

    <!-- Quiet extension prompt instead of raw link pasting -->
    <div
      class="rounded-lg border border-surface-4 bg-surface-1/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <span class="text-secondary">
        Из КБ, Бристоля и Пятёрочки товары с ценой и фото добавляются в 1 клик через расширение
      </span>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 font-medium text-contrast hover:text-brand transition-colors duration-150 shrink-0"
        @click="extModalRef?.open()"
      >
        <Puzzle class="h-3.5 w-3.5 text-secondary" :stroke-width="1.5" aria-hidden="true" />
        <span>Установить</span>
      </button>
    </div>

    <form class="flex flex-col gap-3" @submit.prevent="handleSubmit" @paste="handleFormPaste">
      <input
        ref="photoInputEl"
        type="file"
        accept="image/*"
        class="hidden"
        @change="onPhotoFileChange"
      />

      <!-- Store selection -->
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="storeId in STORE_ORDER"
          :key="storeId"
          type="button"
          :aria-pressed="store === storeId"
          class="h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-150"
          :class="
            store === storeId
              ? 'bg-surface-3 text-contrast border-surface-5'
              : 'bg-transparent text-secondary border-surface-4 hover:text-primary'
          "
          @click="store = storeId"
        >
          <span class="h-1.5 w-1.5 rounded-full" :class="STORES[storeId].dotClass" aria-hidden="true" />
          <span>{{ STORES[storeId].name }}</span>
        </button>
      </div>

      <!-- Title + Price + Qty + Unit -->
      <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <Input
          v-model="title"
          size="medium"
          wrapper-class="sm:col-span-6"
          placeholder="Название"
          aria-label="Название позиции"
          clearable
          :error="Boolean(formError)"
        />
        <div class="grid grid-cols-2 sm:col-span-6 gap-2">
          <Input
            v-model="price"
            type="number"
            min="0"
            step="10"
            size="medium"
            placeholder="Цена"
            :suffix="priceSuffix"
            aria-label="Цена в рублях"
          />
          <Input
            v-model="quantity"
            type="number"
            :min="unit === 'кг' || unit === 'л' ? 0.1 : 1"
            :step="qtyStep"
            size="medium"
            placeholder="Кол-во"
            :suffix="unit"
            aria-label="Количество"
          />
        </div>
      </div>

      <!-- Units + Photo + Propose / Add -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div class="flex flex-wrap items-center gap-1.5 text-xs">
          <div class="inline-flex items-center rounded-lg border border-surface-4 bg-surface-3 p-0.5">
            <button
              v-for="u in ITEM_UNITS"
              :key="u"
              type="button"
              class="h-7 px-2 rounded-md text-xs font-medium transition-colors duration-150"
              :class="
                unit === u
                  ? 'bg-surface-2 text-contrast'
                  : 'text-secondary hover:text-contrast'
              "
              @click="selectUnit(u)"
            >
              {{ u }}
            </button>
          </div>

          <template v-if="imageUrl">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 h-8 pl-1 pr-2.5 rounded-lg border border-surface-5 bg-surface-3 text-contrast hover:border-brand transition-colors"
              title="Нажми, чтобы перекропать"
              @click="cropperRef?.open(imageUrl)"
            >
              <img :src="imageUrl" alt="" class="h-6 w-6 rounded object-cover" />
              <span>Фото</span>
            </button>
            <button
              type="button"
              aria-label="Убрать фото"
              class="h-8 w-8 rounded-lg border border-surface-4 text-secondary hover:text-contrast flex items-center justify-center"
              @click="imageUrl = null"
            >
              <X class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
            </button>
          </template>
          <button
            v-else
            type="button"
            class="h-8 px-3 rounded-lg border border-surface-4 hover:border-surface-5 text-secondary hover:text-contrast inline-flex items-center gap-1.5 transition-colors"
            title="Загрузить фото или вставить Ctrl+V"
            @click="photoInputEl?.click()"
          >
            <ImagePlus class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
            <span>Фото</span>
          </button>
        </div>

        <div class="flex items-center gap-2 ml-auto">
          <Button
            type="base"
            size="md"
            :disabled="submitting"
            title="Добавить как предложение на голосование"
            @click="submitWithStatus('proposed')"
          >
            Предложить
          </Button>
          <Button native-type="submit" type="colored" size="md" :loading="submitting">
            Добавить
          </Button>
        </div>
      </div>

      <p v-if="formError" class="text-xs text-red">{{ formError }}</p>
    </form>

    <!-- Previously added items (capped at 5, removable) -->
    <div v-if="recentItems.length > 0" class="pt-3 border-t border-surface-4 flex flex-col gap-2">
      <span class="text-xs text-secondary">Брали раньше</span>
      <div class="flex flex-wrap gap-1.5">
        <div
          v-for="recent in recentItems.slice(0, 5)"
          :key="recent.id"
          class="inline-flex items-center rounded-md border border-surface-4 bg-surface-1/60 hover:bg-surface-3 transition-colors duration-150 overflow-hidden"
        >
          <button
            type="button"
            class="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 text-xs text-primary hover:text-contrast"
            @click="applyRecent(recent)"
          >
            <StoreBadge :store="recent.store" compact />
            <span class="truncate max-w-[10rem] text-contrast">{{ recent.title }}</span>
            <span v-if="recent.lastPrice > 0" class="font-mono text-secondary tabular-figures">
              {{ formatRub(recent.lastPrice) }}
            </span>
          </button>
          <button
            type="button"
            aria-label="Убрать из недавних"
            class="px-1.5 py-1 text-secondary hover:text-red transition-colors"
            @click="removeRecent(recent.id)"
          >
            <X class="h-3 w-3" :stroke-width="1.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <ImageCropperModal
      ref="cropperRef"
      shape="square"
      :output-size="320"
      header="Обрезать фото товара"
      @crop="imageUrl = $event"
    />

    <ExtensionModal ref="extModalRef" :room-code="String(route.params.code || '')" />
  </section>
</template>
