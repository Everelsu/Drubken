<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy, Download, Puzzle, Smartphone } from 'lucide-vue-next'
import NewModal from '@/shared/ui/NewModal.vue'
import Button from '@/shared/ui/Button.vue'
import { copyToClipboard } from '@/shared/utils/format'

const props = defineProps<{
  roomCode?: string
}>()

const modalRef = ref<InstanceType<typeof NewModal> | null>(null)
const tab = ref<'desktop' | 'mobile'>('desktop')
const copiedBookmarklet = ref(false)

const targetRoomUrl = computed(() => {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return props.roomCode ? `${origin}/p/${props.roomCode}` : origin
})

// Compact bookmarklet that reads title, price, and image from any open KB / Bristol / 5ka page
const bookmarkletHref = computed(() => {
  const dest = targetRoomUrl.value
  const code = `(()=>{const h=location.hostname.toLowerCase();const s=h.includes('krasnoeibeloe')?'kb':h.includes('bristol')?'bristol':h.includes('5ka')?'pyaterochka':'other';const g=q=>document.querySelector(q);let t=(g('h1')?.textContent||g('meta[property="og:title"]')?.content||document.title||'').replace(/\\s*[—–|-]\\s*(купить|цена|Красное|Бристоль|Пят[её]рочка).*$/i,'').trim();let p=0;for(const sel of ['[itemprop="price"]','[class*="price"]']){const el=g(sel);if(!el)continue;const m=(el.getAttribute('content')||el.textContent||'').replace(/\\u00a0/g,' ').match(/(\\d[\\d\\s]{0,6}(?:[.,]\\d{1,2})?)/);if(m){const n=Math.round(Number(m[1].replace(/\\s+/g,'').replace(',','.')));if(n>0&&n<200000){p=n;break;}}}const img=g('meta[property="og:image"]')?.content||g('main img[src]')?.src||g('img[src]')?.src||'';const u=new URL('${dest}');u.searchParams.set('add_store',s);if(t)u.searchParams.set('add_title',t);if(p)u.searchParams.set('add_price',String(p));if(img)u.searchParams.set('add_img',img);u.searchParams.set('add_url',location.href);location.href=u.toString();})()`
  return `javascript:${code}`
})

function open() {
  const isMobile =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  tab.value = isMobile ? 'mobile' : 'desktop'
  modalRef.value?.show()
}

function close() {
  modalRef.value?.hide()
}

async function copyBookmarklet() {
  const ok = await copyToClipboard(bookmarkletHref.value)
  if (ok) {
    copiedBookmarklet.value = true
    setTimeout(() => {
      copiedBookmarklet.value = false
    }, 2000)
  }
}

defineExpose({ open, close })
</script>

<template>
  <NewModal ref="modalRef" header="Добавлять товары в 1 клик" max-width="32rem">
    <div class="flex flex-col gap-4">
      <!-- Tabs -->
      <div class="flex items-center gap-2 border-b border-surface-4">
        <button
          type="button"
          class="pb-2.5 text-xs sm:text-sm font-medium border-b-2 -mb-px inline-flex items-center gap-1.5 transition-colors"
          :class="
            tab === 'desktop'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="tab = 'desktop'"
        >
          <Puzzle class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          <span>Расширение (ПК и Firefox)</span>
        </button>

        <button
          type="button"
          class="pb-2.5 text-xs sm:text-sm font-medium border-b-2 -mb-px inline-flex items-center gap-1.5 transition-colors"
          :class="
            tab === 'mobile'
              ? 'border-brand text-contrast'
              : 'border-transparent text-secondary hover:text-primary'
          "
          @click="tab = 'mobile'"
        >
          <Smartphone class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          <span>С телефона (iOS / Android)</span>
        </button>
      </div>

      <!-- Desktop / Firefox Extension -->
      <div v-if="tab === 'desktop'" class="flex flex-col gap-4 text-sm">
        <p class="text-xs text-secondary leading-relaxed">
          Забирает название, цену и картинку прямо со страниц КБ, Бристоля и Пятёрочки, когда ты сам их листаешь — кнопка «+ Drubken» появляется на карточках и на странице товара.
        </p>

        <a
          href="/api/extension.zip"
          download="drubken-extension.zip"
          class="h-10 px-4 rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Download class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
          Скачать расширение (.zip)
        </a>

        <div class="rounded-lg border border-surface-4 bg-surface-3/60 p-3.5 flex flex-col gap-2 text-xs">
          <span class="font-medium text-contrast">Chrome, Яндекс Браузер, Edge, Brave</span>
          <ol class="list-decimal list-inside space-y-1 text-primary">
            <li>Распакуй скачанный архив в любую папку.</li>
            <li>Открой <code class="font-mono text-contrast">chrome://extensions</code> (в Яндексе — <code class="font-mono text-contrast">browser://extensions</code>).</li>
            <li>Включи «Режим разработчика» и нажми «Загрузить распакованное».</li>
          </ol>
        </div>

        <div class="rounded-lg border border-surface-4 bg-surface-3/60 p-3.5 flex flex-col gap-2 text-xs">
          <span class="font-medium text-contrast">Firefox (ПК)</span>
          <ol class="list-decimal list-inside space-y-1 text-primary">
            <li>Распакуй архив.</li>
            <li>Открой <code class="font-mono text-contrast">about:debugging#/runtime/this-firefox</code>.</li>
            <li>Нажми «Загрузить временное дополнение» и выбери <code class="font-mono text-contrast">manifest.json</code>.</li>
          </ol>
        </div>
      </div>

      <!-- Universal Phone Bookmarklet -->
      <div v-else class="flex flex-col gap-4 text-sm">
        <p class="text-xs text-secondary leading-relaxed">
          Работает вообще везде — в Safari на iPhone, Chrome и Яндекс Браузере на Android и в любом браузере на ПК без установки расширений.
        </p>

        <p v-if="!roomCode" class="rounded-lg border border-surface-4 bg-surface-3 px-3 py-2 text-xs text-brand">
          Открой сначала свою комнату — тогда закладка сразу привяжется к ней.
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <Button type="colored" size="md" :disabled="!roomCode" @click="copyBookmarklet">
            <Check v-if="copiedBookmarklet" class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
            <Copy v-else class="h-4 w-4" :stroke-width="1.5" aria-hidden="true" />
            {{ copiedBookmarklet ? 'Код скопирован' : 'Скопировать код закладки' }}
          </Button>

          <a
            v-if="roomCode"
            :href="bookmarkletHref"
            class="h-9 px-3.5 rounded-lg border border-surface-5 bg-surface-3 text-contrast text-xs font-medium inline-flex items-center gap-1.5 cursor-grab"
            title="Перетащи на панель закладок"
            @click.prevent="copyBookmarklet"
          >
            + В Drubken
          </a>
        </div>

        <div class="rounded-lg border border-surface-4 bg-surface-3/60 p-3.5 flex flex-col gap-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="font-medium text-contrast">Firefox Android (Nightly / Beta / Fennec)</span>
            <a
              href="/api/extension.xpi"
              download="drubken-extension.xpi"
              class="text-brand hover:underline font-medium shrink-0"
            >
              Скачать .xpi
            </a>
          </div>
          <ol class="list-decimal list-inside space-y-1 text-primary">
            <li>Скачай <code class="font-mono text-contrast">drubken-extension.xpi</code> по ссылке справа.</li>
            <li>В Firefox Android: Настройки → О Firefox → тапни 5 раз по логотипу Firefox (включится «Режим отладки»).</li>
            <li>Настройки → «Установить дополнение из файла» → выбери скачанный <code class="font-mono text-contrast">.xpi</code>.</li>
          </ol>
        </div>

        <div class="rounded-lg border border-surface-4 bg-surface-3/60 p-3.5 flex flex-col gap-2 text-xs">
          <span class="font-medium text-contrast">Safari (iPhone), Chrome Android и остальные</span>
          <ol class="list-decimal list-inside space-y-1 text-primary">
            <li>Скопируй код кнопкой выше.</li>
            <li>Добавь любую страницу в закладки браузера и назови её <code class="font-mono text-contrast">Drubken</code>.</li>
            <li>Отредактируй эту закладку и вставь скопированный код в поле «Адрес (URL)».</li>
            <li>Открыл товар в КБ / Бристоле / Пятёрочке → в адресной строке набери <code class="font-mono text-contrast">Drubken</code> и тапни по закладке — товар с ценой и картинкой сразу улетит в комнату.</li>
          </ol>
        </div>
      </div>
    </div>
  </NewModal>
</template>
