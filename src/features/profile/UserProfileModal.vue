<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, Check, Copy, ExternalLink, Phone } from 'lucide-vue-next'
import NewModal from '@/shared/ui/NewModal.vue'
import Button from '@/shared/ui/Button.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import type { ParticipantRecord, PublicUserProfile } from '@/shared/types/party'
import { api } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'
import { copyToClipboard, formatPartyDate } from '@/shared/utils/format'

const router = useRouter()
const { user: currentUser } = useAuth()

const modal = ref<InstanceType<typeof NewModal> | null>(null)
const loading = ref(false)
const errorText = ref('')
const profile = ref<PublicUserProfile | null>(null)
const fallback = ref<ParticipantRecord | null>(null)
const copiedPhone = ref(false)
const copiedLink = ref(false)

const isSelf = computed(
  () => Boolean(currentUser.value && profile.value && currentUser.value.id === profile.value.id),
)

const displayName = computed(() => profile.value?.name || fallback.value?.name || '')
const displayAvatarUrl = computed(() => profile.value?.avatarUrl ?? fallback.value?.avatarUrl ?? null)
const displayAvatarColor = computed(
  () => profile.value?.avatarColor || fallback.value?.avatarColor || '#d99b38',
)
const displayPhone = computed(() => profile.value?.sbpPhone || fallback.value?.sbpPhone || '')

function formatJoinDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

async function open(target: { loginOrId?: string | null; participant?: ParticipantRecord | null }) {
  profile.value = null
  fallback.value = target.participant ?? null
  errorText.value = ''
  copiedPhone.value = false
  copiedLink.value = false
  modal.value?.show()

  const key =
    target.loginOrId ||
    target.participant?.login ||
    target.participant?.userId ||
    null

  if (!key) return

  loading.value = true
  try {
    const res = await api.getUserProfile(key)
    profile.value = res.profile
  } catch (err) {
    if (!fallback.value) {
      errorText.value = err instanceof Error ? err.message : 'Профиль не найден'
    }
  } finally {
    loading.value = false
  }
}

async function copyPhone() {
  if (!displayPhone.value) return
  if (await copyToClipboard(displayPhone.value)) {
    copiedPhone.value = true
    setTimeout(() => {
      copiedPhone.value = false
    }, 1800)
  }
}

async function copyProfileLink() {
  if (!profile.value) return
  const url = `${window.location.origin}/u/${encodeURIComponent(profile.value.login)}`
  if (await copyToClipboard(url)) {
    copiedLink.value = true
    setTimeout(() => {
      copiedLink.value = false
    }, 1800)
  }
}

function goToRoom(roomCode: string) {
  modal.value?.hide()
  router.push(`/p/${roomCode}`)
}

function goToFullPage() {
  if (!profile.value) return
  modal.value?.hide()
  router.push(`/u/${encodeURIComponent(profile.value.login)}`)
}

defineExpose({ open })
</script>

<template>
  <NewModal ref="modal" header="Профиль" max-width="460px">
    <div v-if="loading && !fallback" class="py-8 text-sm text-secondary text-center">
      Загрузка профиля...
    </div>

    <div v-else-if="errorText" class="py-6 text-sm text-red">
      {{ errorText }}
    </div>

    <div v-else class="flex flex-col gap-5">
      <!-- Header -->
      <div class="flex items-center gap-3.5">
        <UserAvatar
          :name="displayName || '?'"
          :avatar-url="displayAvatarUrl"
          :color="displayAvatarColor"
          size="lg"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-lg font-medium text-contrast truncate">{{ displayName }}</h3>
            <span
              v-if="isSelf"
              class="text-[11px] font-medium px-1.5 py-0.5 rounded border border-surface-5 bg-surface-3 text-secondary"
            >
              это ты
            </span>
          </div>
          <div v-if="profile" class="text-xs text-secondary font-mono mt-0.5">
            @{{ profile.login }}
          </div>
          <div v-else class="text-xs text-secondary mt-0.5">Участник без аккаунта</div>
          <div v-if="profile?.createdAt" class="text-xs text-secondary mt-1">
            В Drubken с {{ formatJoinDate(profile.createdAt) }}
          </div>
        </div>
      </div>

      <!-- Stats -->
      <div v-if="profile" class="grid grid-cols-2 gap-2.5">
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-3.5 py-2.5">
          <div class="text-[11px] text-secondary">Комнат</div>
          <div class="text-lg font-mono font-medium text-contrast tabular-figures mt-0.5">
            {{ profile.stats.roomsCount }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-3.5 py-2.5">
          <div class="text-[11px] text-secondary">Добавил позиций</div>
          <div class="text-lg font-mono font-medium text-contrast tabular-figures mt-0.5">
            {{ profile.stats.itemsAddedCount }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-3.5 py-2.5">
          <div class="text-[11px] text-secondary">Отпиздили</div>
          <div class="text-lg font-mono font-medium text-red tabular-figures mt-0.5">
            {{ profile.stats.slapsReceived }}
          </div>
        </div>
        <div class="rounded-lg border border-surface-4 bg-surface-2 px-3.5 py-2.5">
          <div class="text-[11px] text-secondary">Обняли</div>
          <div class="text-lg font-mono font-medium text-green tabular-figures mt-0.5">
            {{ profile.stats.hugsReceived }}
          </div>
        </div>
      </div>

      <!-- SBP phone -->
      <div
        v-if="displayPhone"
        class="rounded-lg border border-surface-4 bg-surface-2 px-3.5 py-2.5 flex items-center justify-between gap-2"
      >
        <div class="min-w-0">
          <div class="text-[11px] text-secondary flex items-center gap-1">
            <Phone class="h-3 w-3" :stroke-width="1.5" aria-hidden="true" />
            <span>Телефон для СБП</span>
          </div>
          <div class="text-sm font-mono text-contrast mt-0.5 truncate">{{ displayPhone }}</div>
        </div>
        <Button type="base" size="sm" @click="copyPhone">
          <Check v-if="copiedPhone" class="h-3.5 w-3.5 text-green" :stroke-width="1.5" />
          <Copy v-else class="h-3.5 w-3.5" :stroke-width="1.5" />
          {{ copiedPhone ? 'Скопировано' : 'Копировать' }}
        </Button>
      </div>

      <!-- Shared / user rooms -->
      <div v-if="profile && profile.rooms.length > 0" class="flex flex-col gap-1.5">
        <div class="text-xs text-secondary">
          {{ isSelf ? 'Твои комнаты' : 'Общие комнаты' }}
        </div>
        <div class="flex flex-col divide-y divide-surface-4 rounded-lg border border-surface-4 bg-surface-2 overflow-hidden max-h-48 overflow-y-auto">
          <button
            v-for="room in profile.rooms"
            :key="room.code"
            type="button"
            class="px-3 py-2 text-left hover:bg-surface-3 transition-colors duration-150 flex items-center justify-between gap-2"
            @click="goToRoom(room.code)"
          >
            <div class="min-w-0">
              <div class="text-sm text-contrast truncate">{{ room.title }}</div>
              <div class="text-[11px] text-secondary font-mono flex items-center gap-2">
                <span>{{ room.code }}</span>
                <span v-if="room.dateTime" class="font-sans">{{ formatPartyDate(room.dateTime) }}</span>
              </div>
            </div>
            <ArrowUpRight class="h-3.5 w-3.5 text-secondary shrink-0" :stroke-width="1.5" />
          </button>
        </div>
      </div>

      <!-- Actions -->
      <div v-if="profile" class="flex items-center justify-end gap-2 pt-2 border-t border-surface-4">
        <Button type="quiet" size="sm" @click="copyProfileLink">
          <Check v-if="copiedLink" class="h-3.5 w-3.5 text-green" :stroke-width="1.5" />
          <Copy v-else class="h-3.5 w-3.5" :stroke-width="1.5" />
          {{ copiedLink ? 'Ссылка скопирована' : 'Ссылка' }}
        </Button>
        <Button type="base" size="sm" @click="goToFullPage">
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="1.5" />
          Страница профиля
        </Button>
      </div>
    </div>
  </NewModal>
</template>
