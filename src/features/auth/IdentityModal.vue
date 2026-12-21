<script setup lang="ts">
import { ref } from 'vue'
import NewModal from '@/shared/ui/NewModal.vue'
import Input from '@/shared/ui/Input.vue'
import Button from '@/shared/ui/Button.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import AccountModal from './AccountModal.vue'
import type { ParticipantRecord } from '@/shared/types/party'
import { getSavedProfile, setSavedProfile } from '@/shared/utils/session'

withDefaults(
  defineProps<{
    participants?: ParticipantRecord[]
    closable?: boolean
    loading?: boolean
  }>(),
  {
    participants: () => [],
    closable: false,
    loading: false,
  },
)

const emit = defineEmits<{
  joinGuest: [payload: { name: string; sbpPhone: string }]
  claimExisting: [participantId: string]
  accountAuthenticated: []
}>()

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const accountModalRef = ref<InstanceType<typeof AccountModal> | null>(null)
const name = ref('')
const sbpPhone = ref('')
const error = ref('')

function open() {
  const saved = getSavedProfile()
  if (saved && !name.value) {
    name.value = saved.name
    sbpPhone.value = saved.sbpPhone
  }
  error.value = ''
  modalRef.value?.show()
}

function close() {
  modalRef.value?.hide()
}

function submitGuest() {
  const trimmed = name.value.trim()
  if (!trimmed) {
    error.value = 'Укажи имя'
    return
  }
  error.value = ''
  setSavedProfile({
    name: trimmed,
    avatarUrl: null,
    authProvider: 'guest',
    vkId: null,
    sbpPhone: sbpPhone.value.trim(),
  })
  emit('joinGuest', { name: trimmed, sbpPhone: sbpPhone.value.trim() })
}

defineExpose({ open, close })
</script>

<template>
  <NewModal
    ref="modalRef"
    header="Представься"
    :closable="closable"
    :close-on-esc="closable"
    :close-on-click-outside="closable"
    max-width="26rem"
  >
    <div class="flex flex-col gap-5">
      <div class="grid grid-cols-2 gap-2">
        <Button type="base" size="md" @click="accountModalRef?.open('login')">
          Войти в аккаунт
        </Button>
        <Button type="base" size="md" @click="accountModalRef?.open('register')">
          Регистрация
        </Button>
      </div>

      <div class="flex items-center gap-3 text-xs text-secondary">
        <span class="h-px flex-1 bg-surface-4" />
        <span>или просто по имени</span>
        <span class="h-px flex-1 bg-surface-4" />
      </div>

      <form class="flex flex-col gap-3" @submit.prevent="submitGuest">
        <div class="flex flex-col gap-1.5">
          <label for="guest-name" class="text-xs font-medium text-contrast">Имя</label>
          <Input
            id="guest-name"
            v-model="name"
            size="medium"
            placeholder="Вася"
            autocomplete="nickname"
            clearable
            :error="Boolean(error)"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="guest-sbp" class="text-xs font-medium text-secondary">
            Телефон для СБП (необязательно)
          </label>
          <Input
            id="guest-sbp"
            v-model="sbpPhone"
            size="standard"
            placeholder="+7 999 000-00-00"
            autocomplete="tel"
            clearable
          />
        </div>

        <p v-if="error" class="text-xs text-red">{{ error }}</p>

        <Button
          native-type="submit"
          type="colored"
          size="lg"
          :loading="loading"
          class="w-full mt-1"
        >
          Войти гостем
        </Button>
      </form>

      <div v-if="participants.length > 0" class="flex flex-col gap-2 pt-4 border-t border-surface-4">
        <span class="text-xs text-secondary">Уже в комнате</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="p in participants"
            :key="p.id"
            type="button"
            class="inline-flex items-center gap-2 rounded-lg border border-surface-4 bg-surface-3 hover:border-surface-5 px-2.5 py-1.5 text-sm text-contrast transition-colors duration-150"
            @click="emit('claimExisting', p.id)"
          >
            <UserAvatar
              :name="p.name"
              :avatar-url="p.avatarUrl"
              :color="p.avatarColor"
              size="xs"
            />
            <span>{{ p.name }}</span>
          </button>
        </div>
      </div>
    </div>
  </NewModal>

  <AccountModal ref="accountModalRef" @authenticated="emit('accountAuthenticated')" />
</template>
