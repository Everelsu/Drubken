import type { StoreId } from './types.js'
import { guessTitleFromUrl } from '../src/shared/utils/url-slug.js'

export interface UrlPreviewResult {
  store: StoreId
  url: string
  title: string
  imageUrl: string | null
  price: number | null
  fetched: boolean
}

export function detectStoreFromUrl(rawUrl: string): StoreId {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase()
    if (host.includes('krasnoeibeloe') || host.includes('k-b.')) return 'kb'
    if (host.includes('bristol')) return 'bristol'
    if (host.includes('5ka') || host.includes('pyaterochka') || host.includes('x5.ru')) {
      return 'pyaterochka'
    }
    return 'other'
  } catch {
    return 'other'
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractMeta(html: string, attr: string, value: string): string | null {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    new RegExp(`<meta[^>]+${attr}=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${escaped}["']`, 'i'),
  ]
  for (const re of patterns) {
    const match = html.match(re)
    if (match?.[1]) return decodeHtmlEntities(match[1])
  }
  return null
}

function extractPriceFromJsonLd(html: string): number | null {
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let match: RegExpExecArray | null
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const json = JSON.parse(match[1])
      const nodes = Array.isArray(json) ? json : [json]
      for (const node of nodes) {
        const offers = node?.offers
        const offer = Array.isArray(offers) ? offers[0] : offers
        const rawPrice = offer?.price ?? offer?.lowPrice ?? node?.price
        if (rawPrice !== undefined && rawPrice !== null) {
          const parsed = Number(String(rawPrice).replace(',', '.').replace(/[^\d.]/g, ''))
          if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed)
        }
      }
    } catch {
      // ignore invalid json-ld blocks
    }
  }
  return null
}

function cleanStoreTitle(title: string): string {
  return title
    .replace(/\s*[—–|-]\s*(купить|цена|Красное\s*&\s*Белое|Красное и Белое|Бристоль|Пят[её]рочка).*$/i, '')
    .trim()
}

function fallbackTitleFromUrl(rawUrl: string): string {
  return guessTitleFromUrl(rawUrl)
}

export async function previewProductUrl(rawUrl: string): Promise<UrlPreviewResult> {
  const trimmed = rawUrl.trim()
  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const store = detectStoreFromUrl(normalizedUrl)

  const fallback: UrlPreviewResult = {
    store,
    url: normalizedUrl,
    title: fallbackTitleFromUrl(normalizedUrl),
    imageUrl: null,
    price: null,
    fetched: false,
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(normalizedUrl)
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return fallback
    }
  } catch {
    return fallback
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3500)

  try {
    const res = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.5',
      },
    })

    if (!res.ok) return fallback

    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('text/html')) return fallback

    const html = (await res.text()).slice(0, 180_000)

    const ogTitle =
      extractMeta(html, 'property', 'og:title') ||
      extractMeta(html, 'name', 'twitter:title') ||
      (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
        ? decodeHtmlEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)![1])
        : null)

    const ogImage =
      extractMeta(html, 'property', 'og:image') || extractMeta(html, 'name', 'twitter:image')

    const metaPrice =
      extractMeta(html, 'property', 'product:price:amount') ||
      extractMeta(html, 'itemprop', 'price')
    let price = extractPriceFromJsonLd(html)
    if (price === null && metaPrice) {
      const parsed = Number(metaPrice.replace(',', '.').replace(/[^\d.]/g, ''))
      if (Number.isFinite(parsed) && parsed > 0) price = Math.round(parsed)
    }

    const cleanedTitle = ogTitle ? cleanStoreTitle(ogTitle) : ''
    // Filter out obvious bot-block titles
    const isBlockedPage =
      /just a moment|cloudflare|ddos|access denied|attention required|403 forbidden|qrator|проверка безопасности|доступ ограничен/i.test(
        cleanedTitle,
      )

    if (isBlockedPage || !cleanedTitle) {
      return fallback
    }

    return {
      store,
      url: normalizedUrl,
      title: cleanedTitle,
      imageUrl: ogImage,
      price,
      fetched: true,
    }
  } catch {
    return fallback
  } finally {
    clearTimeout(timeout)
  }
}
