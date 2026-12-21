<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff, Upload, X } from 'lucide-vue-next'
import NewModal from '@/shared/ui/NewModal.vue'
import Input from '@/shared/ui/Input.vue'
import Button from '@/shared/ui/Button.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import ImageCropperModal from '@/shared/ui/ImageCropperModal.vue'
import { useAuth } from '@/shared/utils/auth'
import { AVATAR_SWATCHES } from '@/shared/utils/avatar'

withDefaults(
  defineProps<{
    closable?: boolean
  }>(),
  {
    closable: true,
  },
)

const emit = defineEmits<{
  authenticated: []
}>()

const { user, login, register, updateProfile, logout } = useAuth()

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const cropperRef = ref<InstanceType<typeof ImageCropperModal> | null>(null)
const fileInputEl = ref<HTMLInputElement | null>(null)
const mode = ref<'login' | 'register'>('login')

const loginInput = ref('')
const passwordInput = ref('')
const showPassword = ref(false)
const nameInput = ref('')
const sbpInput = ref('')
const avatarUrl = ref<string | null>(null)
const avatarColor = ref<string>(AVATAR_SWATCHES[0])

const loading = ref(false)
const error = ref('')
const savedNotice = ref(false)

function open(initialMode: 'login' | 'register' = 'login') {
  mode.value = initialMode
  error.value = ''
  savedNotice.value = false
  if (user.value) {
    nameInput.value = user.value.name
    sbpInput.value = user.value.sbpPhone
    avatarUrl.value = user.value.avatarUrl
    avatarColor.value = user.value.avatarColor || AVATAR_SWATCHES[0]
  } else {
    passwordInput.value = ''
    showPassword.value = false
    avatarUrl.value = null
    avatarColor.value = AVATAR_SWATCHES[0]
  }
  modalRef.value?.show()
}

function close() {
  modalRef.value?.hide()
}

function onAvatarFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  error.value = ''
  cropperRef.value?.open(file)
}

async function handleSubmitAuth() {
  error.value = ''
  loading.value = true
  try {
    if (mode.value === 'login') {
      await login(loginInput.value, passwordInput.value)
    } else {
      await register({
        login: loginInput.value,
        password: passwordInput.value,
        name: nameInput.value,
        avatarUrl: avatarUrl.value,
        avatarColor: avatarColor.value,
        sbpPhone: sbpInput.value,
      })
    }
    emit('authenticated')
    close()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Ошибка входа'
  } finally {
    loading.value = false
  }
}

async function handleSaveProfile() {
  error.value = ''
  loading.value = true
  try {
    await updateProfile({
      name: nameInput.value,
      sbpPhone: sbpInput.value,
      avatarUrl: avatarUrl.value,
      avatarColor: avatarColor.value,
    })
    savedNotice.value = true
    setTimeout(() => {
      savedNotice.value = false
    }, 1800)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не удалось сохранить'
  } finally {
    loading.value = false
  }
}

async function handleLogout() {
  await logout()
  close()
}

defineExpose({ open, close })
</script>

<template>
  <NewModal
    ref="modalRef"
    :header="user ? 'Профиль' : 'Вход или регистрация'"
    :closable="closable"
    :close-on-esc="closable"
    :close-on-click-outside="closable"
    max-width="25rem"
  >
    <input
      ref="fileInputEl"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onAvatarFileChange"
    />

    <!-- Logged-in profile -->
    <form v-if="user" class="flex flex-col gap-4" @submit.prevent="handleSaveProfile">
      <!-- Avatar picker -->
      <div class="flex items-center gap-4">
        <UserAvatar
          :name="nameInput || user.name"
          :avatar-url="avatarUrl"
          :color="avatarColor"
          size="lg"
        />
        <div class="flex flex-col gap-2 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <Button type="base" size="sm" @click="fileInputEl?.click()">
              <Upload class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
              Загрузить фото
            </Button>
            <Button
              v-if="avatarUrl"
              type="quiet"
              size="sm"
              @click="avatarUrl = null"
            >
              <X class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
              Убрать
            </Button>
          </div>
          <div v-if="!avatarUrl" class="flex items-center gap-1.5">
            <button
              v-for="swatch in AVATAR_SWATCHES"
              :key="swatch"
              type="button"
              :aria-label="`Цвет ${swatch}`"
              class="h-5 w-5 rounded-full transition-transform duration-150"
              :class="avatarColor === swatch ? 'ring-2 ring-contrast ring-offset-2 ring-offset-surface-2' : ''"
              :style="{ backgroundColor: swatch }"
              @click="avatarColor = swatch"
            />
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between text-xs text-secondary pt-2 border-t border-surface-4">
        <span>Логин</span>
        <span class="font-mono text-contrast">@{{ user.login }}</span>
      </div>

      <div class="flex flex-col gap-1.5">
        <label for="acc-name" class="text-xs font-medium text-primary">Имя в комнатах</label>
        <Input id="acc-name" v-model="nameInput" size="medium" clearable />
      </div>

      <div class="flex flex-col gap-1.5">
        <label for="acc-sbp" class="text-xs text-secondary">Телефон для СБП</label>
        <Input id="acc-sbp" v-model="sbpInput" size="standard" placeholder="+7 999 000-00-00" clearable />
      </div>

      <p v-if="error" class="text-xs text-red">{{ error }}</p>

      <div class="pt-2 border-t border-surface-4 flex items-center justify-between gap-2">
        <Button type="quiet" color="red" size="md" @click="handleLogout">Выйти</Button>
        <Button native-type="submit" type="colored" size="md" :loading="loading">
          {{ savedNotice ? 'Сохранено' : 'Сохранить' }}
        </Button>
      </div>
    </form>

    <!-- Login / Register -->
    <div v-else class="flex flex-col gap-4">
      <div class="flex items-center gap-4 border-b border-surface-4">
        <button
          type="button"
          class="pb-2 text-sm font-medium border-b-2 -mb-px transition-colors"
          :class="
            mode === 'login'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="mode = 'login'; error = ''"
        >
          Вход
        </button>
        <button
          type="button"
          class="pb-2 text-sm font-medium border-b-2 -mb-px transition-colors"
          :class="
            mode === 'register'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="mode = 'register'; error = ''"
        >
          Регистрация
        </button>
      </div>

      <form class="flex flex-col gap-3" @submit.prevent="handleSubmitAuth">
        <!-- Avatar picker on register -->
        <div v-if="mode === 'register'" class="flex items-center gap-3 pb-1">
          <UserAvatar
            :name="nameInput || loginInput || '?'"
            :avatar-url="avatarUrl"
            :color="avatarColor"
            size="lg"
          />
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <Button type="base" size="sm" @click="fileInputEl?.click()">
                <Upload class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
                Аватарка
              </Button>
              <button
                v-if="avatarUrl"
                type="button"
                class="text-xs text-secondary hover:text-contrast"
                @click="avatarUrl = null"
              >
                Убрать
              </button>
            </div>
            <div v-if="!avatarUrl" class="flex items-center gap-1.5">
              <button
                v-for="swatch in AVATAR_SWATCHES"
                :key="swatch"
                type="button"
                :aria-label="`Цвет ${swatch}`"
                class="h-4 w-4 rounded-full"
                :class="avatarColor === swatch ? 'ring-2 ring-contrast ring-offset-2 ring-offset-surface-2' : ''"
                :style="{ backgroundColor: swatch }"
                @click="avatarColor = swatch"
              />
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="auth-login" class="text-xs font-medium text-primary">Логин</label>
          <Input
            id="auth-login"
            v-model="loginInput"
            size="medium"
            placeholder="nikita"
            autocomplete="username"
            clearable
          />
        </div>

        <div v-if="mode === 'register'" class="flex flex-col gap-1.5">
          <label for="auth-name" class="text-xs font-medium text-primary">Имя (как видно друзьям)</label>
          <Input
            id="auth-name"
            v-model="nameInput"
            size="medium"
            placeholder="Никита"
            autocomplete="nickname"
            clearable
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="auth-pass" class="text-xs font-medium text-primary">Пароль</label>
          <Input
            id="auth-pass"
            v-model="passwordInput"
            :type="showPassword ? 'text' : 'password'"
            size="medium"
            placeholder="Минимум 4 символа"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
          >
            <template #trailing>
              <button
                type="button"
                tabindex="-1"
                :aria-label="showPassword ? 'Скрыть пароль' : 'Показать пароль'"
                class="text-secondary hover:text-contrast p-0.5 rounded transition-colors duration-150 flex items-center"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
                <Eye v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
              </button>
            </template>
          </Input>
        </div>

        <div v-if="mode === 'register'" class="flex flex-col gap-1.5">
          <label for="auth-sbp" class="text-xs text-secondary">Телефон для СБП (необязательно)</label>
          <Input
            id="auth-sbp"
            v-model="sbpInput"
            size="standard"
            placeholder="+7 999 000-00-00"
            autocomplete="tel"
            clearable
          />
        </div>

        <p v-if="error" class="text-xs text-red">{{ error }}</p>

        <Button native-type="submit" type="colored" size="lg" :loading="loading" class="w-full mt-1">
          {{ mode === 'login' ? 'Войти' : 'Создать аккаунт' }}
        </Button>
      </form>
    </div>
  </NewModal>

  <ImageCropperModal
    ref="cropperRef"
    shape="circle"
    :output-size="180"
    header="Обрезать аватарку"
    @crop="avatarUrl = $event"
  />
</template>
