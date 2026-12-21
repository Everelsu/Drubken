<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import IconButton from './IconButton.vue'

const props = withDefaults(
  defineProps<{
    header?: string
    closable?: boolean
    disableClose?: boolean
    closeOnEsc?: boolean
    closeOnClickOutside?: boolean
    maxWidth?: string
  }>(),
  {
    header: '',
    closable: true,
    disableClose: false,
    closeOnEsc: true,
    closeOnClickOutside: true,
    maxWidth: '28rem',
  },
)

const emit = defineEmits<{
  show: []
  hide: []
}>()

const visible = ref(false)

function show() {
  visible.value = true
  emit('show')
}

function hide() {
  if (props.disableClose) return
  visible.value = false
  emit('hide')
}

function onBackdropClick() {
  if (props.closable && props.closeOnClickOutside && !props.disableClose) {
    hide()
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && visible.value && props.closable && props.closeOnEsc && !props.disableClose) {
    hide()
  }
}

watch(visible, (isOpen) => {
  document.body.style.overflow = isOpen ? 'hidden' : ''
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})

defineExpose({ show, hide, visible })
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div
        v-if="visible"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        @click.self="onBackdropClick"
      >
        <div
          role="dialog"
          aria-modal="true"
          class="w-full rounded-[14px] border border-surface-5 bg-surface-2 shadow-floating overflow-hidden flex flex-col max-h-[90vh]"
          :style="{ maxWidth }"
        >
          <div
            v-if="header || $slots.title || closable"
            class="flex items-center justify-between gap-3 px-5 py-4 border-b border-surface-4"
          >
            <div class="flex items-center gap-2 min-w-0">
              <slot name="title">
                <h2 class="text-base font-medium text-contrast truncate">{{ header }}</h2>
              </slot>
            </div>
            <IconButton
              v-if="closable"
              type="quiet"
              size="sm"
              label="Закрыть"
              :disabled="disableClose"
              @click="hide"
            >
              <X class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
            </IconButton>
          </div>

          <div class="p-5 overflow-y-auto">
            <slot />
          </div>

          <div
            v-if="$slots.actions"
            class="flex items-center justify-end gap-2 px-5 py-4 pt-3 border-t border-surface-4"
          >
            <slot name="actions" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}
</style>
