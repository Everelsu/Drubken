<script setup lang="ts">
import { ref } from 'vue'
import { ArrowRight, Check, Copy } from 'lucide-vue-next'
import Button from '@/shared/ui/Button.vue'
import Input from '@/shared/ui/Input.vue'
import UserAvatar from '@/shared/ui/UserAvatar.vue'
import type { ParticipantRecord } from '@/shared/types/party'
import { buildChatSummaryText, type SplitSummary } from '@/shared/utils/bill-split'
import { copyToClipboard, formatRub } from '@/shared/utils/format'

const props = defineProps<{
  partyTitle: string
  shareUrl: string
  summary: SplitSummary
  currentParticipant: ParticipantRecord | null
}>()

const emit = defineEmits<{
  toggleSettlement: [payload: { fromParticipantId: string; toParticipantId: string; paid: boolean }]
  updateSbpPhone: [phone: string]
}>()

const copiedReport = ref(false)
const copiedPhoneId = ref<string | null>(null)
const phoneInput = ref(props.currentParticipant?.sbpPhone ?? '')
const savedPhone = ref(false)

async function copyReport() {
  const text = buildChatSummaryText(props.partyTitle, props.shareUrl, props.summary)
  const ok = await copyToClipboard(text)
  if (ok) {
    copiedReport.value = true
    setTimeout(() => {
      copiedReport.value = false
    }, 2000)
  }
}

async function copyPhone(participantId: string, phone: string) {
  const ok = await copyToClipboard(phone)
  if (ok) {
    copiedPhoneId.value = participantId
    setTimeout(() => {
      copiedPhoneId.value = null
    }, 1800)
  }
}

function savePhone() {
  emit('updateSbpPhone', phoneInput.value.trim())
  savedPhone.value = true
  setTimeout(() => {
    savedPhone.value = false
  }, 1800)
}
</script>

<template>
  <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
    <!-- Left: Receipt summary + Transfers -->
    <div class="card-surface lg:col-span-7 overflow-hidden">
      <div class="p-5 flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <span class="text-xs text-secondary">Всего в списке</span>
          <p class="mt-1 text-2xl font-medium font-mono text-contrast tabular-figures">
            {{ formatRub(summary.totalPlanned) }}
          </p>
        </div>
        <div class="flex items-baseline gap-6 text-right">
          <div>
            <span class="text-xs text-secondary">Оплачено</span>
            <p class="mt-1 text-sm font-mono text-contrast tabular-figures">
              {{ formatRub(summary.totalWithPayer) }}
            </p>
          </div>
          <div v-if="summary.unassignedPaidTotal > 0">
            <span class="text-xs text-secondary">Без плательщика</span>
            <p class="mt-1 text-sm font-mono text-brand tabular-figures">
              {{ formatRub(summary.unassignedPaidTotal) }}
            </p>
          </div>
        </div>
      </div>

      <div class="receipt-divider p-5 flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-medium text-contrast">Переводы</h2>
          <Button type="colored" size="sm" @click="copyReport">
            <Check v-if="copiedReport" class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
            <Copy v-else class="h-3.5 w-3.5" :stroke-width="1.5" aria-hidden="true" />
            {{ copiedReport ? 'Скопировано' : 'Скопировать в чат' }}
          </Button>
        </div>

        <p v-if="summary.transfers.length === 0" class="text-sm text-secondary">
          <template v-if="summary.totalWithPayer === 0">
            Укажи в списке, кто оплатил позиции — переводы появятся здесь.
          </template>
          <template v-else>
            Все в расчёте.
          </template>
        </p>

        <div v-else class="divide-y divide-surface-4 -mx-5 border-t border-surface-4">
          <div
            v-for="t in summary.transfers"
            :key="`${t.from.id}-${t.to.id}`"
            class="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors duration-150"
            :class="t.paid ? 'opacity-60' : ''"
          >
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <UserAvatar
                :name="t.from.name"
                :avatar-url="t.from.avatarUrl"
                :color="t.from.avatarColor"
                size="xs"
              />
              <span class="text-sm font-medium text-contrast">{{ t.from.name }}</span>
              <ArrowRight class="h-3.5 w-3.5 text-secondary shrink-0" :stroke-width="1.5" aria-hidden="true" />
              <UserAvatar
                :name="t.to.name"
                :avatar-url="t.to.avatarUrl"
                :color="t.to.avatarColor"
                size="xs"
              />
              <span class="text-sm font-medium text-contrast">{{ t.to.name }}</span>

              <button
                v-if="t.to.sbpPhone"
                type="button"
                class="text-xs font-mono text-secondary hover:text-contrast transition-colors duration-150 underline decoration-surface-5 underline-offset-2"
                @click="copyPhone(t.to.id, t.to.sbpPhone)"
              >
                {{ copiedPhoneId === t.to.id ? 'Скопировано' : t.to.sbpPhone }}
              </button>
            </div>

            <div class="flex items-center gap-3 ml-auto">
              <span class="font-mono text-sm font-medium text-contrast tabular-figures">
                {{ formatRub(t.amount) }}
              </span>
              <Button
                :type="t.paid ? 'quiet' : 'base'"
                size="sm"
                @click="
                  emit('toggleSettlement', {
                    fromParticipantId: t.from.id,
                    toParticipantId: t.to.id,
                    paid: !t.paid,
                  })
                "
              >
                {{ t.paid ? 'Скинул' : 'Отметить' }}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Right: Member balance table + SBP phone -->
    <div class="lg:col-span-5 flex flex-col gap-5">
      <div class="card-surface overflow-hidden">
        <div class="px-5 py-3.5 border-b border-surface-4">
          <h3 class="text-sm font-medium text-contrast">Баланс</h3>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead>
              <tr class="border-b border-surface-4 text-xs text-secondary">
                <th class="py-2.5 pl-5 pr-2 font-normal">Участник</th>
                <th class="py-2.5 px-2 font-normal text-right">Доля</th>
                <th class="py-2.5 px-2 font-normal text-right">Оплатил</th>
                <th class="py-2.5 pl-2 pr-5 font-normal text-right">Итого</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-surface-4">
              <tr v-for="b in summary.balances" :key="b.participant.id">
                <td class="py-2.5 pl-5 pr-2 font-medium text-contrast">
                  {{ b.participant.name }}
                </td>
                <td class="py-2.5 px-2 text-right font-mono text-xs text-primary tabular-figures">
                  {{ formatRub(b.share) }}
                </td>
                <td class="py-2.5 px-2 text-right font-mono text-xs text-primary tabular-figures">
                  {{ formatRub(b.paid) }}
                </td>
                <td
                  class="py-2.5 pl-2 pr-5 text-right font-mono text-xs font-medium tabular-figures"
                  :class="
                    b.net > 0 ? 'text-green' : b.net < 0 ? 'text-red' : 'text-secondary'
                  "
                >
                  {{ b.net > 0 ? '+' : '' }}{{ formatRub(b.net) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <form
        v-if="currentParticipant"
        class="card-surface p-5 flex flex-col gap-3"
        @submit.prevent="savePhone"
      >
        <label for="sbp-phone" class="text-sm font-medium text-contrast">
          Твой телефон для СБП
        </label>
        <div class="flex items-center gap-2">
          <Input
            id="sbp-phone"
            v-model="phoneInput"
            size="standard"
            wrapper-class="flex-1"
            placeholder="+7 999 000-00-00"
            clearable
          />
          <Button native-type="submit" type="base" size="md">
            {{ savedPhone ? 'Сохранено' : 'Сохранить' }}
          </Button>
        </div>
      </form>
    </div>
  </section>
</template>
