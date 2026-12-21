<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import Button from './Button.vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    id?: string
  }>(),
  {
    placeholder: 'Выбрать дату и время',
    id: undefined,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLElement | null>(null)
const popoverEl = ref<HTMLElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})

const now = new Date()
const viewYear = ref(now.getFullYear())
const viewMonth = ref(now.getMonth())

const selectedYear = ref<number | null>(null)
const selectedMonth = ref<number | null>(null)
const selectedDay = ref<number | null>(null)
const selectedHour = ref<number>(19)
const selectedMinute = ref<number>(0)

const MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
]

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const QUICK_TIMES = [
  { label: '18:00', h: 18, m: 0 },
  { label: '19:00', h: 19, m: 0 },
  { label: '20:00', h: 20, m: 0 },
  { label: '21:00', h: 21, m: 0 },
  { label: '22:00', h: 22, m: 0 },
]
const MINUTES = [0, 15, 30, 45]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function parseFromModel() {
  if (!props.modelValue) {
    selectedYear.value = null
    selectedMonth.value = null
    selectedDay.value = null
    return
  }
  const match = props.modelValue.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!match) return
  const y = Number(match[1])
  const m = Number(match[2]) - 1
  const d = Number(match[3])
  const hh = Number(match[4])
  const mm = Number(match[5])
  selectedYear.value = y
  selectedMonth.value = m
  selectedDay.value = d
  selectedHour.value = hh
  selectedMinute.value = mm
  viewYear.value = y
  viewMonth.value = m
}

function emitValue() {
  if (selectedYear.value === null || selectedMonth.value === null || selectedDay.value === null) {
    emit('update:modelValue', '')
    return
  }
  const iso = `${selectedYear.value}-${pad2(selectedMonth.value + 1)}-${pad2(selectedDay.value)}T${pad2(selectedHour.value)}:${pad2(selectedMinute.value)}`
  emit('update:modelValue', iso)
}

const displayValue = computed(() => {
  if (!props.modelValue) return ''
  const parsed = new Date(props.modelValue)
  if (Number.isNaN(parsed.getTime())) return props.modelValue
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
})

interface CalendarCell {
  day: number
  month: number
  year: number
  inCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
}

const calendarCells = computed<CalendarCell[]>(() => {
  const firstDay = new Date(viewYear.value, viewMonth.value, 1)
  // Monday = 0, Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(viewYear.value, viewMonth.value + 1, 0).getDate()
  const prevMonthDays = new Date(viewYear.value, viewMonth.value, 0).getDate()

  const today = new Date()
  const tY = today.getFullYear()
  const tM = today.getMonth()
  const tD = today.getDate()

  const cells: CalendarCell[] = []

  // Leading days from previous month
  const prevDate = new Date(viewYear.value, viewMonth.value - 1, 1)
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = prevMonthDays - i
    const y = prevDate.getFullYear()
    const m = prevDate.getMonth()
    cells.push({
      day: d,
      month: m,
      year: y,
      inCurrentMonth: false,
      isToday: y === tY && m === tM && d === tD,
      isSelected: selectedYear.value === y && selectedMonth.value === m && selectedDay.value === d,
    })
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      month: viewMonth.value,
      year: viewYear.value,
      inCurrentMonth: true,
      isToday: viewYear.value === tY && viewMonth.value === tM && d === tD,
      isSelected:
        selectedYear.value === viewYear.value &&
        selectedMonth.value === viewMonth.value &&
        selectedDay.value === d,
    })
  }

  // Trailing days to complete 6 rows (42) or 5 rows (35)
  const total = cells.length <= 35 ? 35 : 42
  const nextDate = new Date(viewYear.value, viewMonth.value + 1, 1)
  let nextDay = 1
  while (cells.length < total) {
    const y = nextDate.getFullYear()
    const m = nextDate.getMonth()
    cells.push({
      day: nextDay,
      month: m,
      year: y,
      inCurrentMonth: false,
      isToday: y === tY && m === tM && nextDay === tD,
      isSelected:
        selectedYear.value === y && selectedMonth.value === m && selectedDay.value === nextDay,
    })
    nextDay++
  }

  return cells
})

function updatePosition() {
  if (!triggerEl.value) return
  const rect = triggerEl.value.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const popWidth = Math.min(336, vw - 24)
  const popHeight = popoverEl.value?.offsetHeight || 390

  const left = Math.max(12, Math.min(rect.left, vw - popWidth - 12))
  const spaceBelow = vh - rect.bottom - 12
  const top =
    spaceBelow >= popHeight || spaceBelow >= rect.top
      ? Math.min(rect.bottom + 8, vh - popHeight - 12)
      : Math.max(12, rect.top - popHeight - 8)

  popoverStyle.value = {
    position: 'fixed',
    top: `${Math.max(12, top)}px`,
    left: `${left}px`,
    width: `${popWidth}px`,
    maxHeight: `${vh - 24}px`,
  }
}

function toggleOpen() {
  if (!open.value) {
    parseFromModel()
    open.value = true
    nextTick(updatePosition)
  } else {
    open.value = false
  }
}

function prevMonth() {
  if (viewMonth.value === 0) {
    viewMonth.value = 11
    viewYear.value -= 1
  } else {
    viewMonth.value -= 1
  }
}

function nextMonth() {
  if (viewMonth.value === 11) {
    viewMonth.value = 0
    viewYear.value += 1
  } else {
    viewMonth.value += 1
  }
}

function pickCell(cell: CalendarCell) {
  selectedYear.value = cell.year
  selectedMonth.value = cell.month
  selectedDay.value = cell.day
  viewYear.value = cell.year
  viewMonth.value = cell.month
  emitValue()
}

function pickRelativeDay(offsetDays: number) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  selectedYear.value = d.getFullYear()
  selectedMonth.value = d.getMonth()
  selectedDay.value = d.getDate()
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
  emitValue()
}

function pickNextWeekday(targetDay: number) {
  // targetDay: 5 = Friday, 6 = Saturday
  const d = new Date()
  const current = d.getDay()
  let diff = (targetDay - current + 7) % 7
  if (diff === 0) diff = 0
  d.setDate(d.getDate() + diff)
  selectedYear.value = d.getFullYear()
  selectedMonth.value = d.getMonth()
  selectedDay.value = d.getDate()
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
  emitValue()
}

function setHour(h: number) {
  selectedHour.value = (h + 24) % 24
  if (selectedYear.value === null) pickRelativeDay(0)
  else emitValue()
}

function setMinute(m: number) {
  selectedMinute.value = m
  if (selectedYear.value === null) pickRelativeDay(0)
  else emitValue()
}

function setQuickTime(h: number, m: number) {
  selectedHour.value = h
  selectedMinute.value = m
  if (selectedYear.value === null) pickRelativeDay(0)
  else emitValue()
}

function clear() {
  selectedYear.value = null
  selectedMonth.value = null
  selectedDay.value = null
  emit('update:modelValue', '')
}

function onClickOutside(e: MouseEvent) {
  const target = e.target as Node
  if (
    open.value &&
    rootEl.value &&
    !rootEl.value.contains(target) &&
    (!popoverEl.value || !popoverEl.value.contains(target))
  ) {
    open.value = false
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) {
    open.value = false
  }
}

function onViewportChange() {
  if (open.value) updatePosition()
}

onMounted(() => {
  document.addEventListener('mousedown', onClickOutside)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onClickOutside)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <div ref="rootEl" class="relative">
    <button
      :id="id"
      ref="triggerEl"
      type="button"
      class="h-9 w-full rounded-lg border border-surface-4 bg-surface-3 hover:border-surface-5 px-3 flex items-center justify-between gap-2 text-sm transition-colors duration-150 ease-ui"
      :class="open ? 'border-surface-5' : ''"
      @click="toggleOpen"
    >
      <span class="truncate tabular-figures" :class="displayValue ? 'text-contrast' : 'text-secondary'">
        {{ displayValue || placeholder }}
      </span>
      <span class="flex items-center gap-1 shrink-0">
        <span
          v-if="displayValue"
          role="button"
          tabindex="0"
          aria-label="Очистить дату"
          class="p-0.5 text-secondary hover:text-contrast transition-colors"
          @click.stop="clear"
          @keydown.enter.stop="clear"
        >
          <X class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
        </span>
        <Calendar class="h-4 w-4 text-secondary" :stroke-width="1.5" aria-hidden="true" />
      </span>
    </button>

    <Teleport to="body">
      <Transition name="popover-fade">
        <div
          v-if="open"
          ref="popoverEl"
          :style="popoverStyle"
          class="z-[60] overflow-y-auto rounded-xl border border-surface-5 bg-surface-2 shadow-floating p-4 flex flex-col gap-3"
        >
        <!-- Quick date chips -->
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="h-7 px-2.5 rounded-md border border-surface-4 bg-surface-3 hover:border-surface-5 text-xs text-primary hover:text-contrast transition-colors"
            @click="pickRelativeDay(0)"
          >
            Сегодня
          </button>
          <button
            type="button"
            class="h-7 px-2.5 rounded-md border border-surface-4 bg-surface-3 hover:border-surface-5 text-xs text-primary hover:text-contrast transition-colors"
            @click="pickRelativeDay(1)"
          >
            Завтра
          </button>
          <button
            type="button"
            class="h-7 px-2.5 rounded-md border border-surface-4 bg-surface-3 hover:border-surface-5 text-xs text-primary hover:text-contrast transition-colors"
            @click="pickNextWeekday(5)"
          >
            Пятница
          </button>
          <button
            type="button"
            class="h-7 px-2.5 rounded-md border border-surface-4 bg-surface-3 hover:border-surface-5 text-xs text-primary hover:text-contrast transition-colors"
            @click="pickNextWeekday(6)"
          >
            Суббота
          </button>
        </div>

        <!-- Month header -->
        <div class="flex items-center justify-between pt-1">
          <button
            type="button"
            aria-label="Предыдущий месяц"
            class="h-7 w-7 rounded-md hover:bg-surface-3 text-secondary hover:text-contrast flex items-center justify-center transition-colors"
            @click="prevMonth"
          >
            <ChevronLeft class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          </button>
          <span class="text-sm font-medium text-contrast tabular-figures">
            {{ MONTHS[viewMonth] }} {{ viewYear }}
          </span>
          <button
            type="button"
            aria-label="Следующий месяц"
            class="h-7 w-7 rounded-md hover:bg-surface-3 text-secondary hover:text-contrast flex items-center justify-center transition-colors"
            @click="nextMonth"
          >
            <ChevronRight class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          </button>
        </div>

        <!-- Weekday labels -->
        <div class="grid grid-cols-7 text-center text-[11px] text-secondary">
          <span v-for="w in WEEKDAYS" :key="w" class="py-1">{{ w }}</span>
        </div>

        <!-- Calendar grid -->
        <div class="grid grid-cols-7 gap-0.5">
          <button
            v-for="cell in calendarCells"
            :key="`${cell.year}-${cell.month}-${cell.day}`"
            type="button"
            class="h-8 rounded-md text-xs font-mono tabular-figures transition-colors duration-150"
            :class="[
              cell.isSelected
                ? 'bg-cta-bg text-cta-text font-medium'
                : cell.isToday
                  ? 'border border-brand text-contrast hover:bg-surface-3'
                  : cell.inCurrentMonth
                    ? 'text-contrast hover:bg-surface-3'
                    : 'text-secondary/45 hover:bg-surface-3/60',
            ]"
            @click="pickCell(cell)"
          >
            {{ cell.day }}
          </button>
        </div>

        <!-- 24h Time picker -->
        <div class="pt-3 border-t border-surface-4 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-secondary">Время (24ч)</span>
            <div class="flex items-center gap-1.5 font-mono text-xs tabular-figures">
              <div class="inline-flex items-center rounded-md border border-surface-4 bg-surface-3">
                <button
                  type="button"
                  aria-label="Минус час"
                  class="h-7 w-6 text-secondary hover:text-contrast"
                  @click="setHour(selectedHour - 1)"
                >
                  −
                </button>
                <span class="px-1.5 text-contrast">{{ pad2(selectedHour) }}</span>
                <button
                  type="button"
                  aria-label="Плюс час"
                  class="h-7 w-6 text-secondary hover:text-contrast"
                  @click="setHour(selectedHour + 1)"
                >
                  +
                </button>
              </div>
              <span class="text-secondary">:</span>
              <div class="inline-flex items-center rounded-md border border-surface-4 bg-surface-3 p-0.5 gap-0.5">
                <button
                  v-for="m in MINUTES"
                  :key="m"
                  type="button"
                  class="h-6 px-1.5 rounded text-xs transition-colors"
                  :class="
                    selectedMinute === m
                      ? 'bg-cta-bg text-cta-text font-medium'
                      : 'text-secondary hover:text-contrast'
                  "
                  @click="setMinute(m)"
                >
                  {{ pad2(m) }}
                </button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap gap-1">
            <button
              v-for="qt in QUICK_TIMES"
              :key="qt.label"
              type="button"
              class="h-6 px-2 rounded-md border text-[11px] font-mono tabular-figures transition-colors"
              :class="
                selectedHour === qt.h && selectedMinute === qt.m
                  ? 'border-surface-5 bg-surface-3 text-contrast'
                  : 'border-surface-4 text-secondary hover:text-contrast'
              "
              @click="setQuickTime(qt.h, qt.m)"
            >
              {{ qt.label }}
            </button>
          </div>
        </div>

        <!-- Footer -->
        <div class="pt-2 border-t border-surface-4 flex items-center justify-between">
          <button
            type="button"
            class="text-xs text-secondary hover:text-contrast transition-colors"
            @click="clear"
          >
            Очистить
          </button>
          <Button type="base" size="sm" @click="open = false">Готово</Button>
        </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.popover-fade-enter-active,
.popover-fade-leave-active {
  transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.popover-fade-enter-from,
.popover-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
