<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ArrowUpRight, Check, Copy, Phone } from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import type { PublicUserProfile } from '@/shared/types/party'
import { api } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'
import { copyToClipboard, formatPartyDate } from '@/shared/utils/format'

const route = useRoute()
const router = useRouter()
const { user: currentUser, initAuth } = useAuth()

const loginParam = computed(() => String(route.params.login || '').trim())
const profile = ref<PublicUserProfile | null>(null)
const loading = ref(true)
const errorText = ref('')
const copiedPhone = ref(false)
const copiedLink = ref(false)

const isSelf = computed(
  () => Boolean(currentUser.value && profile.value && currentUser.value.id === profile.value.id),
)

function formatJoinDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

async function loadProfile() {
  if (!loginParam.value) return
  loading.value = true
  errorText.value = ''
  try {
    await initAuth()
    const res = await api.getUserProfile(loginParam.value)
    profile.value = res.profile
  } catch (err) {
    profile.value = null
    errorText.value = err instanceof Error ? err.message : 'Пользователь не найден'
  } finally {
    loading.value = false
  }
}

async function copyPhone() {
  if (!profile.value?.sbpPhone) return
  if (await copyToClipboard(profile.value.sbpPhone)) {
    copiedPhone.value = true
    setTimeout(() => {
      copiedPhone.value = false
    }, 1800)
  }
}

async function copyLink() {
  if (await copyToClipboard(window.location.href)) {
    copiedLink.value = true
    setTimeout(() => {
      copiedLink.value = false
    }, 1800)
  }
}

onMounted(() => void loadProfile())
watch(loginParam, () => void loadProfile())
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 sm:px-6 py-8">
    <button
      type="button"
      class="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-contrast mb-5 transition-colors duration-150"
      @click="router.back()"
    >
      <ArrowLeft class="h-3.5 w-3.5" :stroke-width="1.5" />
      <span>Назад</span>
    </button>

    <div v-if="loading" class="py-12 text-sm text-secondary">Загрузка профиля...</div>

    <div v-else-if="errorText || !profile" class="card-surface p-8 flex flex-col items-start gap-3">
      <h1 class="text-lg font-medium text-contrast">Пользователь не найден</h1>
      <p class="text-sm text-secondary">{{ errorText || 'Проверь логин в ссылке.' }}</p>
      <Button type="base" size="md" @click="router.push('/')">На главную</Button>
    </div>

    <div v-else class="card-surface p-6 sm:p-7 flex flex-col gap-6">
      <div class="flex items-start justify-between gap-4 flex-wrap">
        <div class="flex items-center gap-4">
          <UserAvatar
            :name="profile.name"
            :avatar-url="profile.avatarUrl"
            :color="profile.avatarColor"
            size="lg"
          />
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h1 class="text-2xl font-medium tracking-[-0.02em] text-contrast">
                {{ profile.name }}
              </h1>
              <span
                v-if="isSelf"
                class="text-[11px] font-medium px-2 py-0.5 rounded border border-surface-5 bg-surface-3 text-secondary"
              >
                это ты
              </span>
            </div>
            <div class="text-sm text-secondary font-mono mt-0.5">@{{ profile.login }}</div>
            <div class="text-xs text-secondary mt-1">
              В Drubken с {{ formatJoinDate(profile.createdAt) }}
            </div>
          </div>
        </div>

        <Button type="base" size="sm" @click="copyLink">
          <Check v-if="copiedLink" class="h-3.5 w-3.5 text-green" :stroke-width="1.5" />
          <Copy v-else class="h-3.5 w-3.5" :stroke-width="1.5" />
          {{ copiedLink ? 'Скопировано' : 'Ссылка' }}
        </Button>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-3">
          <div class="text-xs text-secondary">Комнат</div>
          <div class="text-2xl font-mono font-medium text-contrast tabular-figures mt-0.5">
            {{ profile.stats.roomsCount }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-3">
          <div class="text-xs text-secondary">Позиций</div>
          <div class="text-2xl font-mono font-medium text-contrast tabular-figures mt-0.5">
            {{ profile.stats.itemsAddedCount }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-3">
          <div class="text-xs text-secondary">Отпиздили</div>
          <div class="text-2xl font-mono font-medium text-red tabular-figures mt-0.5">
            {{ profile.stats.slapsReceived }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-3">
          <div class="text-xs text-secondary">Обняли</div>
          <div class="text-2xl font-mono font-medium text-green tabular-figures mt-0.5">
            {{ profile.stats.hugsReceived }}
          </div>
        </div>
      </div>

      <div
        v-if="profile.sbpPhone"
        class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-3 flex items-center justify-between gap-3"
      >
        <div>
          <div class="text-xs text-secondary flex items-center gap-1.5">
            <Phone class="h-3.5 w-3.5" :stroke-width="1.5" />
            <span>Телефон для СБП</span>
          </div>
          <div class="text-sm font-mono text-contrast mt-0.5">{{ profile.sbpPhone }}</div>
        </div>
        <Button type="base" size="sm" @click="copyPhone">
          <Check v-if="copiedPhone" class="h-3.5 w-3.5 text-green" :stroke-width="1.5" />
          <Copy v-else class="h-3.5 w-3.5" :stroke-width="1.5" />
          {{ copiedPhone ? 'Скопировано' : 'Копировать' }}
        </Button>
      </div>

      <div class="flex flex-col gap-2">
        <div class="text-xs text-secondary">
          {{ isSelf ? 'Твои комнаты' : 'Общие комнаты' }}
        </div>
        <div
          v-if="profile.rooms.length === 0"
          class="rounded-lg border border-surface-4 bg-surface-2 px-4 py-5 text-sm text-secondary"
        >
          {{ isSelf ? 'Пока нет комнат.' : 'Общих комнат пока нет.' }}
        </div>
        <div
          v-else
          class="flex flex-col divide-y divide-surface-4 rounded-lg border border-surface-4 bg-surface-2 overflow-hidden"
        >
          <button
            v-for="room in profile.rooms"
            :key="room.code"
            type="button"
            class="px-4 py-3 text-left hover:bg-surface-3 transition-colors duration-150 flex items-center justify-between gap-3"
            @click="router.push(`/p/${room.code}`)"
          >
            <div class="min-w-0">
              <div class="text-sm font-medium text-contrast truncate">{{ room.title }}</div>
              <div class="text-xs text-secondary flex items-center gap-2 mt-0.5">
                <span class="font-mono">{{ room.code }}</span>
                <span v-if="room.dateTime">{{ formatPartyDate(room.dateTime) }}</span>
                <span v-if="room.location" class="truncate">{{ room.location }}</span>
              </div>
            </div>
            <ArrowUpRight class="h-4 w-4 text-secondary shrink-0" :stroke-width="1.5" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
