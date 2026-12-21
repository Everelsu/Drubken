<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Circle, Database, Moon, Puzzle, Sun, User } from 'lucide-vue-next'
import IconButton from '@/shared/ui/IconButton.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import ExtensionModal from '@/features/extension/ExtensionModal.vue'
import AccountModal from '@/features/auth/AccountModal.vue'
import { useAuth } from '@/shared/utils/auth'

type ThemeMode = 'dark-mode' | 'oled-mode' | 'light-mode'

const router = useRouter()
const route = useRoute()
const theme = ref<ThemeMode>('dark-mode')
const extModal = ref<InstanceType<typeof ExtensionModal> | null>(null)
const accountModal = ref<InstanceType<typeof AccountModal> | null>(null)
const { user, initAuth } = useAuth()
const THEME_KEY = 'drubken:theme'

const activeRoomCode = computed(() =>
  route.name === 'party-room' ? String(route.params.code || '').toLowerCase() : undefined,
)

const isAdmin = computed(() => user.value?.login.toLowerCase() === 'relsev')

function applyTheme(next: ThemeMode) {
  theme.value = next
  const root = document.documentElement
  root.classList.remove('dark-mode', 'oled-mode', 'light-mode')
  root.classList.add(next)
  localStorage.setItem(THEME_KEY, next)
}

function cycleTheme() {
  const order: ThemeMode[] = ['dark-mode', 'oled-mode', 'light-mode']
  const next = order[(order.indexOf(theme.value) + 1) % order.length]
  applyTheme(next)
}

const themeLabels: Record<ThemeMode, string> = {
  'dark-mode': 'Тема: тёмная',
  'oled-mode': 'Тема: OLED',
  'light-mode': 'Тема: светлая',
}

onMounted(() => {
  void initAuth()
  const saved = localStorage.getItem(THEME_KEY) as ThemeMode | null
  if (saved === 'dark-mode' || saved === 'oled-mode' || saved === 'light-mode') {
    applyTheme(saved)
  } else {
    applyTheme('dark-mode')
  }
})
</script>

<template>
  <header class="sticky top-0 z-30 bg-surface-1/95 backdrop-blur-sm border-b border-surface-4">
    <div class="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
      <button
        type="button"
        class="inline-flex items-center gap-2 text-base font-semibold tracking-tight text-contrast hover:opacity-85 transition-opacity duration-150"
        @click="router.push('/')"
      >
        <span class="h-2 w-2 rounded-full bg-brand" aria-hidden="true" />
        <span>Drubken</span>
      </button>

      <div class="flex items-center gap-3">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 text-sm text-primary hover:text-contrast transition-colors duration-150"
          @click="extModal?.open()"
        >
          <Puzzle class="h-4 w-4 text-secondary" :stroke-width="1.5" aria-hidden="true" />
          <span class="hidden sm:inline">Расширение</span>
        </button>

        <button
          v-if="isAdmin"
          type="button"
          class="inline-flex items-center gap-1.5 text-sm transition-colors duration-150"
          :class="$route.name === 'admin-db' ? 'text-brand font-medium' : 'text-primary hover:text-contrast'"
          @click="router.push('/admin')"
        >
          <Database class="h-4 w-4 text-secondary" :stroke-width="1.5" aria-hidden="true" />
          <span class="hidden sm:inline">БД</span>
        </button>

        <button
          v-if="$route.name !== 'home'"
          type="button"
          class="text-sm text-primary hover:text-contrast transition-colors duration-150"
          @click="router.push('/')"
        >
          Комнаты
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-surface-4 bg-surface-2 hover:border-surface-5 text-xs font-medium text-contrast transition-colors duration-150"
          @click="accountModal?.open()"
        >
          <UserAvatar
            v-if="user"
            :name="user.name"
            :avatar-url="user.avatarUrl"
            :color="user.avatarColor"
            size="xs"
          />
          <User v-else class="h-3.5 w-3.5 text-secondary" :stroke-width="1.5" aria-hidden="true" />
          <span>{{ user ? user.name : 'Войти' }}</span>
        </button>

        <IconButton type="quiet" size="sm" :label="themeLabels[theme]" @click="cycleTheme">
          <Moon v-if="theme === 'dark-mode'" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          <Circle v-else-if="theme === 'oled-mode'" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          <Sun v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  </header>

  <ExtensionModal ref="extModal" :room-code="activeRoomCode" />
  <AccountModal ref="accountModal" />
</template>
