<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Database,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import IconButton from '@/shared/ui/IconButton.vue'
import Input from '@/shared/ui/Input.vue'
import NewModal from '@/shared/ui/NewModal.vue'
import type { AdminColumnMeta, AdminTableMeta } from '@/shared/types/party'
import { api } from '@/shared/utils/api'
import { useAuth } from '@/shared/utils/auth'

const router = useRouter()
const { user, initAuth } = useAuth()

const checkingAuth = ref(true)
const isAdmin = computed(() => user.value?.login.toLowerCase() === 'relsev')

const tables = ref<AdminTableMeta[]>([])
const activeTable = ref('')
const columns = ref<AdminColumnMeta[]>([])
const rows = ref<Record<string, unknown>[]>([])
const totalRows = ref(0)
const searchQuery = ref('')
const pageSize = 50
const offset = ref(0)
const loadingTables = ref(false)
const loadingRows = ref(false)
const errorText = ref('')
const statusText = ref('')

// Row editor modal
const rowModal = ref<InstanceType<typeof NewModal> | null>(null)
const editingMode = ref<'create' | 'edit'>('edit')
const editingRowid = ref<number | null>(null)
const formValues = ref<Record<string, string>>({})
const formNulls = ref<Record<string, boolean>>({})
const savingRow = ref(false)
const rowError = ref('')

// Room admins management panel
const showRoomAdmins = ref(false)
const adminRooms = ref<
  Array<{
    id: string
    code: string
    title: string
    adminParticipantId: string | null
    participants: Array<{ id: string; name: string; login: string | null }>
  }>
>([])
const loadingRooms = ref(false)

async function loadAdminRooms() {
  loadingRooms.value = true
  try {
    const res = await api.adminListRooms()
    adminRooms.value = res.rooms
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : 'Ошибка загрузки комнат'
  } finally {
    loadingRooms.value = false
  }
}

async function handleSetRoomAdmin(roomCode: string, participantId: string) {
  errorText.value = ''
  try {
    await api.adminSetRoomAdmin(roomCode, participantId)
    statusText.value = `Админ комнаты ${roomCode} обновлён`
    await loadAdminRooms()
    if (activeTable.value === 'parties') await loadRows()
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : 'Не удалось назначить админа'
  }
}

// SQL console
const showSql = ref(false)
const sqlInput = ref('SELECT id, login, name, created_at FROM users ORDER BY created_at DESC LIMIT 20;')
const sqlLoading = ref(false)
const sqlError = ref('')
const sqlResult = ref<{
  mode: 'query' | 'exec'
  columns: string[]
  rows: Record<string, unknown>[]
  changes: number
} | null>(null)

let searchTimer: ReturnType<typeof setTimeout> | null = null

const currentPage = computed(() => Math.floor(offset.value / pageSize) + 1)
const totalPages = computed(() => Math.max(1, Math.ceil(totalRows.value / pageSize)))

async function loadTables(selectFirst = false) {
  loadingTables.value = true
  errorText.value = ''
  try {
    const res = await api.adminListTables()
    tables.value = res.tables
    if ((selectFirst || !activeTable.value) && res.tables.length > 0) {
      activeTable.value = res.tables[0].name
    }
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : 'Не удалось загрузить таблицы'
  } finally {
    loadingTables.value = false
  }
}

async function loadRows() {
  if (!activeTable.value) return
  loadingRows.value = true
  errorText.value = ''
  try {
    const res = await api.adminGetTableRows(activeTable.value, {
      search: searchQuery.value,
      limit: pageSize,
      offset: offset.value,
    })
    columns.value = res.columns
    rows.value = res.rows
    totalRows.value = res.total
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : 'Ошибка загрузки строк'
  } finally {
    loadingRows.value = false
  }
}

function selectTable(name: string) {
  activeTable.value = name
  searchQuery.value = ''
  offset.value = 0
  void loadRows()
}

function formatCell(colName: string, value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  const str = String(value)
  if (colName === 'password_hash' && str.length > 16) {
    return `${str.slice(0, 12)}…`
  }
  if (str.startsWith('data:image/')) {
    return `[image ${Math.round(str.length / 1024)} KB]`
  }
  if (str.length > 80) {
    return `${str.slice(0, 80)}…`
  }
  return str
}

function openCreateRow() {
  editingMode.value = 'create'
  editingRowid.value = null
  rowError.value = ''
  const vals: Record<string, string> = {}
  const nulls: Record<string, boolean> = {}
  for (const col of columns.value) {
    if (col.dfltValue !== null) {
      vals[col.name] = col.dfltValue.replace(/^'(.*)'$/, '$1')
      nulls[col.name] = false
    } else if (!col.notnull) {
      vals[col.name] = ''
      nulls[col.name] = true
    } else {
      vals[col.name] = ''
      nulls[col.name] = false
    }
  }
  formValues.value = vals
  formNulls.value = nulls
  rowModal.value?.show()
}

function openEditRow(row: Record<string, unknown>) {
  editingMode.value = 'edit'
  editingRowid.value = Number(row.__rowid)
  rowError.value = ''
  const vals: Record<string, string> = {}
  const nulls: Record<string, boolean> = {}
  for (const col of columns.value) {
    const raw = row[col.name]
    if (raw === null || raw === undefined) {
      vals[col.name] = ''
      nulls[col.name] = true
    } else {
      vals[col.name] = String(raw)
      nulls[col.name] = false
    }
  }
  formValues.value = vals
  formNulls.value = nulls
  rowModal.value?.show()
}

function parseFieldForSubmit(col: AdminColumnMeta): string | number | null {
  if (formNulls.value[col.name]) return null
  const raw = formValues.value[col.name] ?? ''
  const upperType = col.type.toUpperCase()
  if ((upperType.includes('INT') || upperType.includes('REAL') || upperType.includes('NUM')) && raw !== '') {
    const num = Number(raw)
    if (Number.isFinite(num)) return num
  }
  return raw
}

async function handleSaveRow() {
  if (!activeTable.value) return
  savingRow.value = true
  rowError.value = ''
  try {
    const payload: Record<string, unknown> = {}
    for (const col of columns.value) {
      // Skip empty auto-increment integer PK on create
      if (
        editingMode.value === 'create' &&
        col.pk > 0 &&
        col.type.toUpperCase().includes('INT') &&
        (formNulls.value[col.name] || !formValues.value[col.name]?.trim())
      ) {
        continue
      }
      payload[col.name] = parseFieldForSubmit(col)
    }

    if (editingMode.value === 'create') {
      await api.adminInsertRow(activeTable.value, payload)
      statusText.value = `Строка добавлена в ${activeTable.value}`
    } else if (editingRowid.value !== null) {
      await api.adminUpdateRow(activeTable.value, editingRowid.value, payload)
      statusText.value = `Строка #${editingRowid.value} обновлена`
    }

    rowModal.value?.hide()
    await Promise.all([loadTables(false), loadRows()])
  } catch (err) {
    rowError.value = err instanceof Error ? err.message : 'Ошибка сохранения'
  } finally {
    savingRow.value = false
  }
}

async function handleDeleteRow(row: Record<string, unknown>) {
  const rowid = Number(row.__rowid)
  if (!Number.isFinite(rowid) || !activeTable.value) return
  const ok = window.confirm(`Удалить строку #${rowid} из таблицы "${activeTable.value}"?`)
  if (!ok) return

  errorText.value = ''
  try {
    await api.adminDeleteRow(activeTable.value, rowid)
    statusText.value = `Строка #${rowid} удалена`
    await Promise.all([loadTables(false), loadRows()])
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : 'Ошибка удаления'
  }
}

async function runSql() {
  if (!sqlInput.value.trim()) return
  sqlLoading.value = true
  sqlError.value = ''
  try {
    const res = await api.adminExecSql(sqlInput.value)
    sqlResult.value = res
    if (res.mode === 'exec') {
      await Promise.all([loadTables(false), loadRows()])
    }
  } catch (err) {
    sqlError.value = err instanceof Error ? err.message : 'Ошибка выполнения SQL'
    sqlResult.value = null
  } finally {
    sqlLoading.value = false
  }
}

function prevPage() {
  if (offset.value <= 0) return
  offset.value = Math.max(0, offset.value - pageSize)
  void loadRows()
}

function nextPage() {
  if (offset.value + pageSize >= totalRows.value) return
  offset.value += pageSize
  void loadRows()
}

watch(searchQuery, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    offset.value = 0
    void loadRows()
  }, 220)
})

onMounted(async () => {
  await initAuth()
  checkingAuth.value = false
  if (isAdmin.value) {
    await loadTables(true)
    await loadRows()
  }
})
</script>

<template>
  <div class="max-w-[90rem] mx-auto px-4 sm:px-6 py-6 sm:py-8">
    <div v-if="checkingAuth" class="py-12 text-sm text-secondary">Проверка доступа...</div>

    <div
      v-else-if="!isAdmin"
      class="max-w-md mx-auto card-surface p-8 flex flex-col items-start gap-3 mt-8"
    >
      <div class="inline-flex items-center gap-2 text-contrast font-medium">
        <Database class="h-4 w-4 text-brand" :stroke-width="1.5" />
        <span>Доступ ограничен</span>
      </div>
      <p class="text-sm text-secondary">
        Редактор базы данных открыт только для аккаунта <span class="font-mono text-contrast">@relsev</span>.
      </p>
      <Button type="base" size="md" @click="router.push('/')">На главную</Button>
    </div>

    <div v-else class="flex flex-col gap-5">
      <!-- Header -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <Database class="h-5 w-5 text-brand" :stroke-width="1.5" />
            <h1 class="text-xl sm:text-2xl font-medium tracking-[-0.02em] text-contrast">
              База данных SQLite
            </h1>
            <span class="text-xs font-mono text-secondary px-2 py-0.5 rounded border border-surface-4 bg-surface-2">
              @{{ user?.login }}
            </span>
          </div>
          <p v-if="statusText" class="text-xs text-green mt-1">{{ statusText }}</p>
        </div>

        <div class="flex items-center gap-2">
          <Button
            type="base"
            size="sm"
            @click="
              showRoomAdmins = !showRoomAdmins;
              if (showRoomAdmins && adminRooms.length === 0) void loadAdminRooms()
            "
          >
            <Crown class="h-3.5 w-3.5 text-brand" :stroke-width="1.5" />
            Админы комнат
          </Button>
          <Button type="base" size="sm" @click="showSql = !showSql">
            <Terminal class="h-3.5 w-3.5" :stroke-width="1.5" />
            SQL
          </Button>
          <Button
            type="base"
            size="sm"
            :loading="loadingTables || loadingRows"
            @click="loadTables(false).then(() => loadRows())"
          >
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="1.5" />
            Обновить
          </Button>
          <Button type="colored" size="sm" :disabled="!activeTable" @click="openCreateRow">
            <Plus class="h-3.5 w-3.5" :stroke-width="1.5" />
            Строка
          </Button>
        </div>
      </div>

      <!-- Room Admins Manager -->
      <div v-if="showRoomAdmins" class="card-surface p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium text-primary">Назначение админов комнат</span>
          <Button type="quiet" size="sm" :loading="loadingRooms" @click="loadAdminRooms">
            Обновить
          </Button>
        </div>
        <div v-if="adminRooms.length === 0" class="text-xs text-secondary">Комнат пока нет</div>
        <div v-else class="divide-y divide-surface-4 rounded-lg border border-surface-4 bg-surface-1 overflow-hidden">
          <div
            v-for="room in adminRooms"
            :key="room.id"
            class="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div class="min-w-0">
              <span class="font-medium text-contrast">{{ room.title }}</span>
              <span class="ml-2 font-mono text-secondary">{{ room.code }}</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-secondary">Админ:</span>
              <select
                v-if="room.participants.length > 0"
                :value="room.adminParticipantId || ''"
                class="h-8 rounded-lg border border-surface-4 bg-surface-2 px-2.5 text-xs text-contrast focus:outline-none focus:border-surface-5"
                @change="handleSetRoomAdmin(room.code, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="m in room.participants" :key="m.id" :value="m.id">
                  {{ m.name }}{{ m.login ? ` (@${m.login})` : '' }}
                </option>
              </select>
              <span v-else class="text-secondary">нет участников</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Optional SQL Console -->
      <div v-if="showSql" class="card-surface p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium text-primary">SQL-консоль (прямой запрос к drubken.db)</span>
          <Button type="colored" size="sm" :loading="sqlLoading" @click="runSql">
            <Play class="h-3.5 w-3.5" :stroke-width="1.5" />
            Выполнить
          </Button>
        </div>
        <textarea
          v-model="sqlInput"
          rows="3"
          spellcheck="false"
          class="w-full rounded-lg border border-surface-4 bg-surface-1 px-3 py-2 font-mono text-xs text-contrast focus:outline-none focus:border-surface-5 resize-y"
          @keydown.ctrl.enter.prevent="runSql"
        />
        <div v-if="sqlError" class="text-xs text-red font-mono">{{ sqlError }}</div>
        <div v-if="sqlResult" class="flex flex-col gap-2">
          <div class="text-xs text-secondary font-mono">
            <template v-if="sqlResult.mode === 'query'">
              Найдено строк: {{ sqlResult.rows.length }}
            </template>
            <template v-else>
              Запрос выполнен, затронуто строк: {{ sqlResult.changes }}
            </template>
          </div>
          <div
            v-if="sqlResult.mode === 'query' && sqlResult.columns.length > 0"
            class="overflow-x-auto rounded-lg border border-surface-4 max-h-64"
          >
            <table class="w-full text-left border-collapse text-xs font-mono">
              <thead class="bg-surface-3 text-secondary sticky top-0">
                <tr>
                  <th
                    v-for="col in sqlResult.columns"
                    :key="col"
                    class="px-3 py-2 border-b border-surface-4 font-medium whitespace-nowrap"
                  >
                    {{ col }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-surface-4">
                <tr v-for="(r, idx) in sqlResult.rows" :key="idx" class="hover:bg-surface-3/40">
                  <td
                    v-for="col in sqlResult.columns"
                    :key="col"
                    class="px-3 py-1.5 whitespace-nowrap text-primary"
                  >
                    {{ formatCell(col, r[col]) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Table selector pills -->
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="t in tables"
          :key="t.name"
          type="button"
          class="h-8 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-2 transition-colors duration-150"
          :class="
            activeTable === t.name
              ? 'bg-surface-3 text-contrast border-surface-5'
              : 'bg-surface-2 text-secondary border-surface-4 hover:text-contrast'
          "
          @click="selectTable(t.name)"
        >
          <span>{{ t.name }}</span>
          <span class="text-[11px] text-secondary tabular-figures">{{ t.rowCount }}</span>
        </button>
      </div>

      <!-- Search + pagination bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="w-full sm:w-80">
          <Input
            v-model="searchQuery"
            size="small"
            clearable
            :placeholder="`Поиск по ${activeTable || 'таблице'}...`"
          >
            <template #prefix>
              <Search class="h-3.5 w-3.5 text-secondary" :stroke-width="1.5" />
            </template>
          </Input>
        </div>

        <div class="flex items-center gap-2 text-xs text-secondary font-mono tabular-figures">
          <span>Всего: {{ totalRows }}</span>
          <span>·</span>
          <span>Стр. {{ currentPage }} / {{ totalPages }}</span>
          <IconButton
            type="quiet"
            size="sm"
            label="Предыдущая страница"
            :disabled="offset <= 0"
            @click="prevPage"
          >
            <ChevronLeft class="h-4 w-4" :stroke-width="1.5" />
          </IconButton>
          <IconButton
            type="quiet"
            size="sm"
            label="Следующая страница"
            :disabled="offset + pageSize >= totalRows"
            @click="nextPage"
          >
            <ChevronRight class="h-4 w-4" :stroke-width="1.5" />
          </IconButton>
        </div>
      </div>

      <div v-if="errorText" class="text-xs text-red">{{ errorText }}</div>

      <!-- Data Grid -->
      <div class="card-surface overflow-hidden">
        <div v-if="loadingRows && rows.length === 0" class="p-8 text-sm text-secondary text-center">
          Загрузка данных...
        </div>
        <div v-else-if="rows.length === 0" class="p-8 text-sm text-secondary text-center">
          В таблице {{ activeTable }} нет записей
        </div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs">
            <thead class="bg-surface-3/80 text-secondary border-b border-surface-4">
              <tr>
                <th class="px-3 py-2.5 font-mono font-medium whitespace-nowrap w-20">Действия</th>
                <th
                  v-for="col in columns"
                  :key="col.name"
                  class="px-3 py-2.5 font-mono font-medium whitespace-nowrap"
                >
                  <span>{{ col.name }}</span>
                  <span v-if="col.pk > 0" class="ml-1 text-[10px] text-brand">PK</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-surface-4 font-mono">
              <tr
                v-for="row in rows"
                :key="String(row.__rowid)"
                class="hover:bg-surface-3/40 transition-colors duration-100"
              >
                <td class="px-2 py-1.5 whitespace-nowrap">
                  <div class="inline-flex items-center gap-0.5">
                    <IconButton
                      type="quiet"
                      size="sm"
                      label="Редактировать"
                      @click="openEditRow(row)"
                    >
                      <Pencil class="h-3.5 w-3.5" :stroke-width="1.5" />
                    </IconButton>
                    <IconButton
                      type="quiet"
                      size="sm"
                      label="Удалить"
                      @click="handleDeleteRow(row)"
                    >
                      <Trash2 class="h-3.5 w-3.5 text-red" :stroke-width="1.5" />
                    </IconButton>
                  </div>
                </td>
                <td
                  v-for="col in columns"
                  :key="col.name"
                  class="px-3 py-2 whitespace-nowrap max-w-[260px] truncate cursor-pointer"
                  :class="
                    row[col.name] === null || row[col.name] === undefined
                      ? 'text-secondary italic'
                      : 'text-primary'
                  "
                  :title="row[col.name] !== null && row[col.name] !== undefined ? String(row[col.name]) : 'NULL'"
                  @dblclick="openEditRow(row)"
                >
                  {{ formatCell(col.name, row[col.name]) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Row Edit / Create Modal -->
    <NewModal
      ref="rowModal"
      :header="
        editingMode === 'create'
          ? `Новая строка · ${activeTable}`
          : `Редактировать #${editingRowid} · ${activeTable}`
      "
      max-width="560px"
    >
      <form class="flex flex-col gap-3.5 max-h-[70vh] overflow-y-auto pr-1" @submit.prevent="handleSaveRow">
        <div v-for="col in columns" :key="col.name" class="flex flex-col gap-1">
          <div class="flex items-center justify-between gap-2">
            <label :for="`col-${col.name}`" class="text-xs font-mono text-contrast flex items-center gap-1.5">
              <span>{{ col.name }}</span>
              <span class="text-[10px] text-secondary">{{ col.type || 'ANY' }}</span>
              <span v-if="col.pk > 0" class="text-[10px] text-brand">PK</span>
            </label>
            <label v-if="!col.notnull" class="inline-flex items-center gap-1 text-[11px] text-secondary cursor-pointer">
              <input
                v-model="formNulls[col.name]"
                type="checkbox"
                class="accent-brand rounded"
              />
              <span>NULL</span>
            </label>
          </div>

          <textarea
            v-if="(formValues[col.name]?.length ?? 0) > 80 || col.name === 'avatar_url' || col.name === 'votes' || col.name === 'split_member_ids'"
            :id="`col-${col.name}`"
            v-model="formValues[col.name]"
            :disabled="formNulls[col.name]"
            rows="2"
            spellcheck="false"
            class="w-full rounded-lg border border-surface-4 bg-surface-2 px-3 py-1.5 font-mono text-xs text-contrast focus:outline-none focus:border-surface-5 disabled:opacity-40 resize-y"
          />
          <input
            v-else
            :id="`col-${col.name}`"
            v-model="formValues[col.name]"
            :disabled="formNulls[col.name]"
            type="text"
            spellcheck="false"
            class="w-full h-9 rounded-lg border border-surface-4 bg-surface-2 px-3 font-mono text-xs text-contrast focus:outline-none focus:border-surface-5 disabled:opacity-40"
          />
        </div>

        <div v-if="rowError" class="text-xs text-red font-mono">{{ rowError }}</div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-surface-4">
          <Button type="quiet" size="md" @click="rowModal?.hide()">Отмена</Button>
          <Button native-type="submit" type="colored" size="md" :loading="savingRow">
            {{ editingMode === 'create' ? 'Добавить' : 'Сохранить' }}
          </Button>
        </div>
      </form>
    </NewModal>
  </div>
</template>
