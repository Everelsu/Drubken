export type StoreId = 'kb' | 'bristol' | 'pyaterochka' | 'other'

export function detectStoreFromUrl(rawUrl: string): StoreId {
  const lower = rawUrl.toLowerCase()
  if (lower.includes('krasnoeibeloe') || lower.includes('k-b.')) return 'kb'
  if (lower.includes('bristol')) return 'bristol'
  if (lower.includes('5ka') || lower.includes('pyaterochka') || lower.includes('x5.ru')) {
    return 'pyaterochka'
  }
  return 'other'
}

const BRAND_WORDS: Record<string, string> = {
  lays: "Lay's",
  pringles: 'Pringles',
  doritos: 'Doritos',
  cheetos: 'Cheetos',
  coca: 'Coca',
  cola: 'Cola',
  pepsi: 'Pepsi',
  sprite: 'Sprite',
  fanta: 'Fanta',
  schweppes: 'Schweppes',
  lipton: 'Lipton',
  rich: 'Rich',
  burn: 'Burn',
  adrenaline: 'Adrenaline',
  rush: 'Rush',
  red: 'Red',
  bull: 'Bull',
  monster: 'Monster',
  heineken: 'Heineken',
  bud: 'Bud',
  corona: 'Corona',
  extra: 'Extra',
  hoegaarden: 'Hoegaarden',
  kronenbourg: 'Kronenbourg',
  blanc: 'Blanc',
  stella: 'Stella',
  artois: 'Artois',
  tuborg: 'Tuborg',
  carlsberg: 'Carlsberg',
  kozel: 'Kozel',
  velkopopovicky: 'Velkopopovický',
  essa: 'Essa',
  garages: 'Garage',
  garage: 'Garage',
  somersby: 'Somersby',
  jack: 'Jack',
  daniels: "Daniel's",
  jameson: 'Jameson',
  ballantines: "Ballantine's",
  chivas: 'Chivas',
  regal: 'Regal',
  bacardi: 'Bacardi',
  captain: 'Captain',
  morgan: 'Morgan',
  jagermeister: 'Jägermeister',
  martini: 'Martini',
  absolut: 'Absolut',
  finlandia: 'Finlandia',
  beefeater: 'Beefeater',
  gordons: "Gordon's",
  bombay: 'Bombay',
  sapphire: 'Sapphire',
  olmeca: 'Olmeca',
  hennessy: 'Hennessy',
  ararat: 'Арарат',
  dobry: 'Добрый',
  baltika: 'Балтика',
  zhiguli: 'Жигули',
  zhigulevskoe: 'Жигулевское',
  stary: 'Старый',
  melnik: 'Мельник',
  miller: 'Miller',
  ipa: 'IPA',
  apa: 'APA',
  lager: 'Lager',
  zero: 'Zero',
  light: 'Light',
  original: 'Original',
  classic: 'Classic',
  gold: 'Gold',
  silver: 'Silver',
  black: 'Black',
  white: 'White',
  dry: 'Dry',
  brut: 'Brut',
}

const UNIT_WORDS: Record<string, string> = {
  l: 'л',
  ml: 'мл',
  g: 'г',
  gr: 'г',
  kg: 'кг',
  sht: 'шт',
  up: 'уп',
  b: 'б',
  banka: 'банка',
  but: 'бут',
  pet: 'ПЭТ',
  steklo: 'стекло',
  zhb: 'ж/б',
}

const DIGRAPHS: Array<[string, string]> = [
  ['shch', 'щ'],
  ['sch', 'щ'],
  ['yo', 'ё'],
  ['zh', 'ж'],
  ['kh', 'х'],
  ['ts', 'ц'],
  ['ch', 'ч'],
  ['sh', 'ш'],
  ['yu', 'ю'],
  ['ju', 'ю'],
  ['ya', 'я'],
  ['ja', 'я'],
  ['ye', 'е'],
  ['je', 'е'],
  ['iy', 'ий'],
  ['yj', 'ый'],
  ['yy', 'ый'],
  ['ij', 'ий'],
]

const SINGLE_MAP: Record<string, string> = {
  a: 'а',
  b: 'б',
  v: 'в',
  g: 'г',
  d: 'д',
  e: 'е',
  z: 'з',
  i: 'и',
  j: 'й',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  f: 'ф',
  h: 'х',
  c: 'ц',
  y: 'ы',
  w: 'в',
  x: 'кс',
  q: 'к',
}

function transliterateWord(word: string): string {
  const lower = word.toLowerCase()
  if (/^\d+([.,]\d+)?%?$/.test(lower)) return lower
  if (BRAND_WORDS[lower]) return BRAND_WORDS[lower]
  if (UNIT_WORDS[lower]) return UNIT_WORDS[lower]
  // Already contains Cyrillic
  if (/[а-яё]/i.test(word)) return word

  // Common Russian word-endings in translit
  let src = lower
  let out = ''
  let i = 0
  while (i < src.length) {
    let matched = false
    for (const [lat, cyr] of DIGRAPHS) {
      if (src.startsWith(lat, i)) {
        out += cyr
        i += lat.length
        matched = true
        break
      }
    }
    if (matched) continue
    const ch = src[i]
    // 'y' at start of word before vowel is usually 'й' / handled by digraphs; 'e' at start is 'е'
    out += SINGLE_MAP[ch] ?? ch
    i += 1
  }
  return out
}

const SKIP_SEGMENTS = new Set([
  'catalog',
  'product',
  'products',
  'item',
  'items',
  'goods',
  'card',
  'shop',
  'store',
  'ru',
  'detail',
])

export function guessTitleFromUrl(rawUrl: string): string {
  try {
    const normalized = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`
    const parsed = new URL(normalized)
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean)

    // Pick the last meaningful non-numeric, non-generic segment
    let slug = ''
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i].replace(/\.(html?|php)$/i, '')
      if (!seg) continue
      if (SKIP_SEGMENTS.has(seg.toLowerCase())) continue
      if (/^_*\d+_*$/.test(seg)) continue
      slug = seg
      break
    }

    if (!slug) return ''

    // Clean leading/trailing separators and trailing numeric product IDs (e.g. -123456)
    let cleaned = slug
      .replace(/^[_-]+|[_-]+$/g, '')
      .replace(/[_-]\d{4,}$/, '')
      // Convert decimal numbers like 0_45 or 1_5 to 0.45 / 1.5
      .replace(/(^|[_-])(\d+)[_-](\d{1,2})(?=[_-]|$)/g, '$1$2.$3')
      .replace(/[_-]+/g, ' ')
      .trim()

    if (!cleaned) return ''

    const words = cleaned.split(/\s+/).filter(Boolean).map(transliterateWord)
    if (words.length === 0) return ''

    // Capitalize first letter
    const joined = words.join(' ')
    return joined.charAt(0).toUpperCase() + joined.slice(1)
  } catch {
    return ''
  }
}
