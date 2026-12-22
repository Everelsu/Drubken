(() => {
  const host = window.location.hostname.toLowerCase()
  const STORE = host.includes('krasnoeibeloe')
    ? 'kb'
    : host.includes('bristol')
      ? 'bristol'
      : host.includes('5ka')
        ? 'pyaterochka'
        : 'other'

  // Parse a string like "239.99 ₽" or "1 290 ₽" into rounded rubles
  function parsePriceString(text) {
    if (!text) return 0
    const normalized = String(text)
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    const match = normalized.match(/(\d[\d\s]{0,6}(?:[.,]\d{1,2})?)\s*(?:₽|руб|р\.?)/i)
    const raw = match ? match[1] : normalized.match(/^(\d[\d\s]{0,6}(?:[.,]\d{1,2})?)$/)?.[1]
    if (!raw) return 0
    const num = Number(raw.replace(/\s+/g, '').replace(',', '.'))
    return Number.isFinite(num) && num > 0 && num < 200000 ? Math.round(num) : 0
  }

  function isCrossedOut(el) {
    let cur = el
    for (let i = 0; i < 4 && cur && cur !== document.body; i++) {
      if (cur.tagName === 'S' || cur.tagName === 'DEL') return true
      if (/old|strike|cross|regular|before|prev/i.test(String(cur.className || ''))) return true
      const st = window.getComputedStyle(cur)
      if (st.textDecorationLine && st.textDecorationLine.includes('line-through')) return true
      cur = cur.parentElement
    }
    return false
  }

  // Smart DOM price extractor: handles split rubles + superscript kopecks (e.g. <span>249</span><sup>99</sup> -> 250, NOT 24999!)
  function extractPriceFromElement(el) {
    if (!el || isCrossedOut(el)) return null

    // 1. Meta / itemprop content attribute is always clean decimal
    const attrVal = el.getAttribute('content')
    if (attrVal) {
      const n = Number(attrVal.replace(',', '.').replace(/[^\d.]/g, ''))
      if (Number.isFinite(n) && n > 0 && n < 200000) {
        return { value: Math.round(n), fontSize: parseFloat(window.getComputedStyle(el).fontSize) || 14 }
      }
    }

    // 2. Collect text tokens from child nodes with their computed font sizes
    const tokens = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      const parent = node.parentElement
      if (!parent || isCrossedOut(parent)) continue
      const txt = (node.nodeValue || '').replace(/\u00a0/g, ' ').trim()
      if (!txt) continue
      const fs = parseFloat(window.getComputedStyle(parent).fontSize) || 14
      const isSup =
        parent.tagName === 'SUP' ||
        /kop|cent|frac|small|dec|sub/i.test(String(parent.className || ''))
      tokens.push({ txt, fs, isSup })
    }

    if (tokens.length === 0) return null

    // Look for split pattern: [rubles token] followed by [2-digit kopecks token with smaller font or <sup>]
    const numericTokens = tokens
      .map((t) => ({
        ...t,
        clean: t.txt.replace(/[₽рубр.\s]/gi, '').replace(',', '.'),
      }))
      .filter((t) => /^\d+(?:\.\d{1,2})?$/.test(t.clean))

    if (numericTokens.length === 0) return null

    let value = 0
    let mainFontSize = numericTokens[0].fs

    if (
      numericTokens.length >= 2 &&
      !numericTokens[0].clean.includes('.') &&
      /^\d{2}$/.test(numericTokens[1].clean) &&
      (numericTokens[1].fs < numericTokens[0].fs - 1 || numericTokens[1].isSup)
    ) {
      // Split rubles + kopecks: "249" + "99" -> 249.99 -> 250 ₽
      value = Math.round(Number(`${numericTokens[0].clean}.${numericTokens[1].clean}`))
      mainFontSize = numericTokens[0].fs
    } else if (numericTokens[0].clean.includes('.')) {
      value = Math.round(Number(numericTokens[0].clean))
    } else {
      // Check if whole element text has explicit decimal (e.g. "239.99 ₽")
      const joined = tokens.map((t) => t.txt).join(' ')
      const explicitDec = joined.match(/(\d[\d\s]{0,5}[.,]\d{1,2})/)
      if (explicitDec) {
        value = Math.round(Number(explicitDec[1].replace(/\s+/g, '').replace(',', '.')))
      } else {
        value = Math.round(Number(numericTokens[0].clean))
      }
    }

    if (!Number.isFinite(value) || value <= 0 || value >= 200000) return null
    return { value, fontSize: mainFontSize }
  }

  // Pick the active (discounted) price inside a container (card or product page)
  function findBestPriceInContainer(container) {
    const candidates = []
    const seen = new Set()

    const selectors = [
      '[itemprop="price"]',
      '[class*="price"]',
      '[class*="Price"]',
      '[data-qa*="price"]',
    ]

    for (const sel of selectors) {
      container.querySelectorAll(sel).forEach((el) => {
        if (seen.has(el)) return
        seen.add(el)
        if (el.closest('.drubken-ext-card-btn, .drubken-ext-fab')) return
        if (isCrossedOut(el)) return
        const txt = (el.textContent || '').trim()
        if (!txt || txt.length > 40) return
        // Skip containers that hold BOTH old and new price if a narrower child also matches
        const hasChildPrice = el.querySelector('[class*="price"], [class*="Price"], [itemprop="price"]')
        if (hasChildPrice && /old|strike|cross/i.test(el.innerHTML)) {
          // Only skip if child isn't just kopecks
          const childHasRub = /₽|руб/i.test(hasChildPrice.textContent || '')
          if (childHasRub) return
        }
        const parsed = extractPriceFromElement(el)
        if (parsed) {
          candidates.push(parsed)
        }
      })
    }

    // Fallback: scan small leaf elements containing ₽
    if (candidates.length === 0) {
      container.querySelectorAll('span, div, p, strong, b').forEach((el) => {
        if (el.closest('.drubken-ext-card-btn, .drubken-ext-fab')) return
        if (el.children.length > 3 || isCrossedOut(el)) return
        const txt = (el.textContent || '').trim()
        if (/₽|руб/i.test(txt) && txt.length <= 28) {
          const parsed = extractPriceFromElement(el)
          if (parsed) candidates.push(parsed)
        }
      })
    }

    if (candidates.length === 0) return 0

    // Prefer largest font size (active sale price is always biggest), tie-break by lowest price (discounted)
    candidates.sort((a, b) => {
      if (Math.abs(b.fontSize - a.fontSize) >= 2) return b.fontSize - a.fontSize
      return a.value - b.value
    })
    return candidates[0].value
  }

  function absoluteUrl(src) {
    if (!src) return null
    try {
      return new URL(src, window.location.origin).toString()
    } catch {
      return null
    }
  }

  function extractJsonLdProduct() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]')
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script.textContent || '')
        const list = Array.isArray(parsed) ? parsed : [parsed]
        for (const node of list) {
          if (node?.['@type'] === 'Product' || node?.offers) {
            const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers
            const img = Array.isArray(node.image) ? node.image[0] : node.image
            const price = parsePriceString(offers?.price ?? offers?.lowPrice ?? '')
            return {
              title: typeof node.name === 'string' ? node.name.trim() : '',
              price,
              imageUrl: typeof img === 'string' ? absoluteUrl(img) : null,
            }
          }
        }
      } catch {
        // ignore invalid json-ld
      }
    }
    return null
  }

  function isProductPage() {
    const p = window.location.pathname.toLowerCase()
    const segs = p.split('/').filter(Boolean)
    if (STORE === 'kb') {
      // KB category pages are /catalog/<category>/ (2 segments), product pages have 3+ segments
      return segs[0] === 'catalog' && segs.length >= 3 && Boolean(document.querySelector('h1'))
    }
    if (STORE === 'bristol') {
      // Strict: ONLY /product/<id>, NEVER /category/<id>
      return segs[0] === 'product' && segs.length >= 2
    }
    if (STORE === 'pyaterochka') {
      // Strict: ONLY /product/<slug>, NEVER /catalog/<cat>
      return segs[0] === 'product' && segs.length >= 2
    }
    return false
  }

  function detectUnitInContainer(container) {
    if (!container) return 'шт'
    const nodes = container.querySelectorAll('p, span, div, small')
    for (const el of nodes) {
      if (el.closest('.drubken-ext-card-btn, .drubken-ext-fab')) continue
      if (el.children.length > 2) continue
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (!txt || txt.length > 50) continue
      if (/(?:цена\s+)?за\s*(?:1\s*)?кг\b|\/\s*кг\b/i.test(txt)) return 'кг'
      if (/(?:цена\s+)?за\s*100\s*г\b|\/\s*100\s*г\b/i.test(txt)) return 'г'
      if (/(?:цена\s+)?за\s*(?:1\s*)?л\b|\/\s*л\b/i.test(txt)) return 'л'
    }
    return 'шт'
  }

  function extractProductFromPage() {
    const ld = extractJsonLdProduct()

    const h1Text = document.querySelector('h1')?.textContent?.trim() || ''
    const ogTitle =
      document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || ''
    const title = (h1Text || ld?.title || ogTitle)
      .replace(/\s*[—–|-]\s*(купить|цена|Красное|Бристоль|Пят[её]рочка).*$/i, '')
      .trim()

    const mainScope = document.querySelector('main') || document.body
    const domPrice = findBestPriceInContainer(mainScope)
    const price = domPrice || ld?.price || 0
    const unit = detectUnitInContainer(mainScope)

    const isBadImg = (u) =>
      !u ||
      /^data:image\/svg/i.test(u) ||
      /\.svg(\?|$)/i.test(u) ||
      /logo|icon|favicon|sprite|placeholder|share|og_image|default_og|banner|badge|flag|arrow|avatar|appstore|googleplay|rustore|qr/i.test(
        u,
      )

    function getImgSrc(img) {
      const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset') || ''
      const firstSrcset = srcset ? srcset.split(',')[0].trim().split(/\s+/)[0] : ''
      const raw =
        img.currentSrc ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-lazy') ||
        img.getAttribute('data-src') ||
        img.getAttribute('src') ||
        firstSrcset
      return absoluteUrl(raw)
    }

    function pickBestProductImage() {
      const titleWords = title
        .toLowerCase()
        .split(/[^а-яёa-z0-9]+/i)
        .filter((w) => w.length >= 4)

      const candidates = []

      if (ld?.imageUrl && !isBadImg(ld.imageUrl)) {
        candidates.push({ url: ld.imageUrl, score: 55 })
      }

      document.querySelectorAll('a[data-fancybox][href], a[href*="/upload/iblock/"]').forEach((a) => {
        const href = absoluteUrl(a.getAttribute('href'))
        if (href && !isBadImg(href) && /\.(jpe?g|png|webp)(\?|$)/i.test(href)) {
          candidates.push({ url: href, score: 85 })
        }
      })

      document.querySelectorAll('img').forEach((img) => {
        const url = getImgSrc(img)
        if (!url || isBadImg(url)) return
        const rect = img.getBoundingClientRect()
        if (rect.width < 60 || rect.height < 60) return

        let score = 0
        if (/\/upload\/(resize_cache\/)?iblock\//i.test(url)) score += 75
        if (/x5static|5ka\.ru\/media|okolo\.app|bristol\.ru\/upload|cdn\.bristol/i.test(url)) score += 70

        if (
          img.closest(
            '[itemtype*="Product"], .product_item_images, [class*="product-image"], [class*="product_image"], [class*="gallery"], [class*="slider"], [class*="detail"]',
          )
        ) {
          score += 45
        } else if (img.closest('main, article')) {
          score += 20
        }

        if (
          img.closest(
            'header, footer, nav, [class*="recommend"], [class*="similar"], [class*="related"], [class*="also"], [class*="viewed"]',
          )
        ) {
          score -= 80
        }

        const alt = (img.getAttribute('alt') || img.getAttribute('title') || '').toLowerCase()
        if (alt && titleWords.length > 0) {
          const matches = titleWords.filter((w) => alt.includes(w)).length
          score += Math.min(40, matches * 15)
        }

        if (rect.width >= 150 && rect.height >= 150) score += 25
        if (rect.top >= 0 && rect.top < 800) score += 20

        candidates.push({ url, score })
      })

      candidates.sort((a, b) => b.score - a.score)
      if (candidates.length > 0 && candidates[0].score > 0) {
        return candidates[0].url
      }

      const ogImg = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
      const absOg = ogImg ? absoluteUrl(ogImg) : null
      return absOg && !isBadImg(absOg) ? absOg : null
    }

    const imageUrl = pickBestProductImage()

    return {
      store: STORE,
      title,
      price,
      unit,
      imageUrl,
      url: window.location.href,
    }
  }

  function isJunkCardText(str) {
    const s = (str || '').replace(/\s+/g, ' ').trim()
    if (s.length < 4) return true
    if (/^[-+−]?\s*\d+\s*%$/.test(s)) return true
    if (/%\s*от\s*\d+/i.test(s)) return true
    if (/^\d[\d\s.,]*\s*(₽|руб|р\.?|шт|г|кг|мл|л)$/i.test(s)) return true
    if (
      /^(хит|новинка|акция|выгодно|суперцена|скидка|в корзину|добавить в корзину|наличие|\+\s*drubken|добавлено|нет названия|кб|бристоль|пят[её]рочка|россия|италия|франция|испания|грузия|армения)$/i.test(
        s,
      )
    ) {
      return true
    }
    return false
  }

  function extractFromCard(cardEl) {
    const linkEl = cardEl.querySelector('a[href*="/product/"], a[href*="/catalog/"], a[href]')
    const url = linkEl ? absoluteUrl(linkEl.getAttribute('href')) : window.location.href

    const imgEl = cardEl.querySelector('img[src], img[data-src]')
    const imageUrl = absoluteUrl(
      imgEl?.currentSrc || imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src') || '',
    )

    const titleCandidates = []
    const imgAlt = (imgEl?.getAttribute('alt') || imgEl?.getAttribute('title') || '').trim()
    if (!isJunkCardText(imgAlt)) {
      titleCandidates.push({ text: imgAlt, score: 65 + Math.min(40, imgAlt.length) })
    }
    const linkTitle = (linkEl?.getAttribute('title') || linkEl?.getAttribute('aria-label') || '').trim()
    if (!isJunkCardText(linkTitle)) {
      titleCandidates.push({ text: linkTitle, score: 60 + Math.min(40, linkTitle.length) })
    }

    cardEl
      .querySelectorAll('[class*="name"], [class*="title"], h2, h3, h4, p, a, span')
      .forEach((el) => {
        if (el.closest('.drubken-ext-card-btn')) return
        if (el.children.length > 2) return
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim()
        if (isJunkCardText(txt)) return
        if (/₽|руб/i.test(txt)) return
        let score = Math.min(50, txt.length)
        if (/name|title/i.test(String(el.className || ''))) score += 25
        if (/^(H2|H3|H4|P)$/.test(el.tagName)) score += 15
        titleCandidates.push({ text: txt, score })
      })

    titleCandidates.sort((a, b) => b.score - a.score)
    const title = titleCandidates[0]?.text || ''

    const price = findBestPriceInContainer(cardEl)
    const unit = detectUnitInContainer(cardEl)

    return { store: STORE, title, price, unit, imageUrl, url }
  }

  function decorateCatalogCards() {
    const cardSelectors = [
      '.product_item_wrap',
      '.catalog_product_item',
      '[class*="ProductCard"]',
      '[class*="product-card"]',
      '[data-qa*="product"]',
      'article:has(img):has(a[href*="/product/"])',
      'div:has(> a[href*="/catalog/"]):has(img)',
    ]

    const candidates = new Set()
    for (const sel of cardSelectors) {
      try {
        document.querySelectorAll(sel).forEach((el) => candidates.add(el))
      } catch {
        // ignore unsupported selector
      }
    }

    for (const card of candidates) {
      if (
        card.dataset.drubkenBound === '1' ||
        card.closest('[data-drubken-bound="1"]') ||
        card.querySelector('.drubken-ext-card-btn')
      ) {
        continue
      }
      const rect = card.getBoundingClientRect()
      if (rect.width < 130 || rect.height < 160 || rect.width > 520) continue
      if (!card.querySelector('img')) continue
      // On product detail pages, never put a catalog "+ Drubken" button on the main product hero photo
      if (isProductPage()) {
        const cardLink = card.querySelector('a[href*="/product/"], a[href*="/catalog/"]')
        if (!cardLink) continue
        const href = absoluteUrl(cardLink.getAttribute('href'))
        if (!href || href === window.location.href) continue
      }

      card.dataset.drubkenBound = '1'
      const style = window.getComputedStyle(card)
      if (style.position === 'static') {
        card.style.position = 'relative'
      }

      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'drubken-ext-card-btn'
      btn.innerHTML = '<span class="drubken-ext-dot"></span><span>+ Drubken</span>'
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()

        const data = extractFromCard(card)
        if (!data.title) {
          btn.dataset.state = 'error'
          btn.lastElementChild.textContent = 'Нет названия'
          setTimeout(() => {
            delete btn.dataset.state
            btn.lastElementChild.textContent = '+ Drubken'
          }, 1500)
          return
        }

        btn.disabled = true
        btn.lastElementChild.textContent = '...'
        const cardUnit = data.unit || 'шт'
        const cardQty = cardUnit === 'г' || cardUnit === 'мл' ? 100 : 1
        chrome.runtime.sendMessage(
          { type: 'ADD_ITEM', item: { ...data, quantity: cardQty, unit: cardUnit } },
          (res) => {
          btn.disabled = false
          if (res?.ok) {
            btn.dataset.state = 'done'
            btn.lastElementChild.textContent = data.price > 0 ? `${data.price} ₽ ✓` : 'Добавлено'
          } else {
            btn.dataset.state = 'error'
            btn.lastElementChild.textContent = 'Нет комнаты'
            alert(res?.error || 'Открой свою комнату Drubken, чтобы подключить расширение')
          }
          setTimeout(() => {
            delete btn.dataset.state
            btn.lastElementChild.textContent = '+ Drubken'
          }, 1800)
        })
      })

      card.appendChild(btn)
    }
  }

  // Floating bar ONLY on product detail pages
  const EXT_UNITS = ['шт', 'кг', 'г', 'л', 'мл']
  let fabEl = null
  let fabQty = 1
  let fabUnit = 'шт'
  let fabUnitLocked = false
  let fabPrice = 0
  let fabPriceLocked = false
  let lastFabUrl = ''

  function stepForUnit(u) {
    if (u === 'кг' || u === 'л') return 0.5
    if (u === 'г' || u === 'мл') return 100
    return 1
  }

  function defaultQtyForUnit(u) {
    if (u === 'г' || u === 'мл') return 100
    return 1
  }

  function priceSuffixForUnit(unit) {
    if (unit === 'кг') return '₽/кг'
    if (unit === 'л') return '₽/л'
    if (unit === 'шт') return '₽/шт'
    return '₽'
  }

  function renderProductFab() {
    if (!isProductPage()) {
      if (fabEl) {
        fabEl.remove()
        fabEl = null
        lastFabUrl = ''
      }
      return
    }

    const data = extractProductFromPage()
    if (!data.title) return
    if (fabEl && lastFabUrl === window.location.href) {
      if (!fabUnitLocked && data.unit && data.unit !== fabUnit) {
        fabUnit = data.unit
        fabQty = defaultQtyForUnit(fabUnit)
        const qtyInput = fabEl.querySelector('[data-qty-input]')
        if (qtyInput && document.activeElement !== qtyInput) qtyInput.value = String(fabQty)
        fabEl.querySelectorAll('[data-unit]').forEach((b) => {
          b.dataset.active = b.dataset.unit === fabUnit ? '1' : '0'
        })
      }
      if (!fabPriceLocked && data.price > 0 && data.price !== fabPrice) {
        fabPrice = data.price
        const priceInput = fabEl.querySelector('[data-price-input]')
        if (priceInput && document.activeElement !== priceInput) {
          priceInput.value = String(fabPrice)
        }
      }
      const titleNode = fabEl.querySelector('.drubken-ext-fab__title')
      const suffixNode = fabEl.querySelector('[data-price-suffix]')
      if (titleNode) titleNode.textContent = data.title
      if (suffixNode) suffixNode.textContent = priceSuffixForUnit(fabUnit)
      if (data.imageUrl) {
        const existingImg = fabEl.querySelector('.drubken-ext-fab__img')
        if (existingImg) {
          if (existingImg.getAttribute('src') !== data.imageUrl) {
            existingImg.setAttribute('src', data.imageUrl)
          }
        } else {
          const topEl = fabEl.querySelector('.drubken-ext-fab__top')
          if (topEl) {
            const img = document.createElement('img')
            img.className = 'drubken-ext-fab__img'
            img.src = data.imageUrl
            img.alt = ''
            topEl.prepend(img)
          }
        }
      }
      return
    }

    lastFabUrl = window.location.href
    fabUnit = data.unit || 'шт'
    fabQty = defaultQtyForUnit(fabUnit)
    fabUnitLocked = false
    fabPrice = data.price || 0
    fabPriceLocked = false
    if (fabEl) fabEl.remove()

    let showSetup = false

    const unitButtonsHtml = EXT_UNITS.map(
      (u) =>
        `<button type="button" data-unit="${u}" data-active="${u === fabUnit ? '1' : '0'}">${u}</button>`,
    ).join('')

    fabEl = document.createElement('div')
    fabEl.className = 'drubken-ext-fab'
    fabEl.innerHTML = `
      <div class="drubken-ext-fab__top">
        ${data.imageUrl ? `<img class="drubken-ext-fab__img" src="${data.imageUrl}" alt="" />` : ''}
        <div class="drubken-ext-fab__meta">
          <div class="drubken-ext-fab__title"></div>
          <div class="drubken-ext-fab__price-edit">
            <input type="text" inputmode="decimal" data-price-input value="${fabPrice > 0 ? fabPrice : ''}" placeholder="Цена" title="Можно поменять цену вручную" />
            <span data-price-suffix>${priceSuffixForUnit(fabUnit)}</span>
          </div>
        </div>
      </div>
      <div class="drubken-ext-fab__units">${unitButtonsHtml}</div>
      <div class="drubken-ext-fab__actions">
        <div class="drubken-ext-fab__qty">
          <button type="button" data-act="dec">−</button>
          <input type="text" inputmode="decimal" data-qty-input value="${fabQty}" title="Введи количество с клавиатуры" />
          <button type="button" data-act="inc">+</button>
        </div>
        <button type="button" class="drubken-ext-fab__submit" data-mode="approved">В Drubken</button>
        <button type="button" class="drubken-ext-fab__submit" data-mode="proposed" style="flex:0 0 auto;background:#262421;color:#efe9de;border:1px solid rgba(239,233,222,0.14)">Предложить</button>
      </div>
      <div class="drubken-ext-fab__status">
        <span data-status-text></span>
      </div>
      <form class="drubken-ext-fab__setup" style="display:none">
        <input data-setup-url placeholder="Ссылка на комнату (.../p/abc123)" />
        <button type="submit">Подключить комнату</button>
      </form>
    `

    fabEl.querySelector('.drubken-ext-fab__title').textContent = data.title

    const qtyInput = fabEl.querySelector('[data-qty-input]')
    const priceInput = fabEl.querySelector('[data-price-input]')
    const suffixNode = fabEl.querySelector('[data-price-suffix]')
    const submitBtn = fabEl.querySelector('[data-mode="approved"]')
    const proposeBtn = fabEl.querySelector('[data-mode="proposed"]')
    const statusText = fabEl.querySelector('[data-status-text]')
    const setupForm = fabEl.querySelector('.drubken-ext-fab__setup')
    const setupUrlInput = fabEl.querySelector('[data-setup-url]')

    priceInput.addEventListener('input', () => {
      fabPriceLocked = true
      const parsed = Number(priceInput.value.replace(',', '.').replace(/[^\d.]/g, ''))
      fabPrice = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0
    })

    qtyInput.addEventListener('input', () => {
      const parsed = Number(qtyInput.value.replace(',', '.'))
      if (Number.isFinite(parsed) && parsed > 0) {
        fabQty = fabUnit === 'кг' || fabUnit === 'л' ? Math.round(parsed * 100) / 100 : Math.round(parsed)
      }
    })
    qtyInput.addEventListener('blur', () => {
      qtyInput.value = String(fabQty)
    })

    fabEl.querySelectorAll('[data-unit]').forEach((unitBtn) => {
      unitBtn.addEventListener('click', () => {
        fabUnit = unitBtn.dataset.unit || 'шт'
        fabUnitLocked = true
        fabQty = defaultQtyForUnit(fabUnit)
        qtyInput.value = String(fabQty)
        fabEl.querySelectorAll('[data-unit]').forEach((b) => {
          b.dataset.active = b.dataset.unit === fabUnit ? '1' : '0'
        })
        if (suffixNode) suffixNode.textContent = priceSuffixForUnit(fabUnit)
      })
    })

    fabEl.querySelector('[data-act="dec"]').addEventListener('click', () => {
      const step = stepForUnit(fabUnit)
      const next = Math.round((fabQty - step) * 100) / 100
      if (next >= step) {
        fabQty = next
        qtyInput.value = String(fabQty)
      }
    })
    fabEl.querySelector('[data-act="inc"]').addEventListener('click', () => {
      const step = stepForUnit(fabUnit)
      fabQty = Math.round((fabQty + step) * 100) / 100
      qtyInput.value = String(fabQty)
    })

    function updateStatusFromState(st) {
      const active = (st?.rooms || []).find((r) => r.code === st?.activeCode)
      const activeSession = st?.activeCode ? st?.sessions?.[st.activeCode] : null
      const who = st?.profile?.name || activeSession?.name || ''
      if (active) {
        showSetup = false
        setupForm.style.display = 'none'
        statusText.textContent = `${active.title || active.code}${who ? ' · ' + who : ''}`
      } else {
        showSetup = true
        setupForm.style.display = 'flex'
        statusText.textContent = 'Подключи комнату ниже'
      }
    }

    setupForm.addEventListener('submit', (e) => {
      e.preventDefault()
      const raw = setupUrlInput.value.trim()
      try {
        const parsed = new URL(raw)
        const match = parsed.pathname.match(/\/p\/([a-z0-9]+)/i)
        if (!match) {
          statusText.textContent = 'Нужна ссылка вида .../p/abc123'
          return
        }
        chrome.runtime.sendMessage(
          {
            type: 'ADD_MANUAL_ROOM',
            payload: { serverUrl: parsed.origin, code: match[1].toLowerCase(), name: '' },
          },
          (res) => {
            if (res?.state) updateStatusFromState(res.state)
          },
        )
      } catch {
        statusText.textContent = 'Некорректная ссылка'
      }
    })

    function sendFabItem(btn, status, defaultLabel) {
      const fresh = extractProductFromPage()
      const finalPrice = fabPriceLocked ? fabPrice : (fabPrice || fresh.price || 0)
      btn.disabled = true
      btn.textContent = '...'
      chrome.runtime.sendMessage(
        {
          type: 'ADD_ITEM',
          item: { ...fresh, price: finalPrice, quantity: fabQty, unit: fabUnit, splitMode: 'all', status },
        },
        (res) => {
          btn.disabled = false
          if (res?.ok) {
            btn.dataset.state = 'done'
            btn.textContent = status === 'proposed' ? 'Предложено' : 'Добавлено'
            statusText.textContent = `${fabQty} ${fabUnit} → ${res.roomTitle || 'корзина'}`
            setTimeout(() => {
              delete btn.dataset.state
              btn.textContent = defaultLabel
            }, 2000)
          } else {
            btn.textContent = defaultLabel
            statusText.textContent = res?.error || 'Не удалось добавить'
            if (!showSetup) {
              showSetup = true
              setupForm.style.display = 'flex'
            }
          }
        },
      )
    }

    submitBtn.addEventListener('click', () => sendFabItem(submitBtn, 'approved', 'В Drubken'))
    proposeBtn.addEventListener('click', () => sendFabItem(proposeBtn, 'proposed', 'Предложить'))

    chrome.runtime.sendMessage({ type: 'GET_STATE' }, (res) => {
      updateStatusFromState(res?.state || null)
    })

    document.body.appendChild(fabEl)
  }

  let tickTimer = null
  let lastSeenHref = window.location.href

  function scheduleScan() {
    if (tickTimer) return
    tickTimer = setTimeout(() => {
      tickTimer = null
      renderProductFab()
      decorateCatalogCards()
    }, 250)
  }

  // Handle SPA route transitions (5ka.ru, bristol.ru) cleanly
  setInterval(() => {
    if (window.location.href !== lastSeenHref) {
      lastSeenHref = window.location.href
      scheduleScan()
    }
  }, 500)

  window.addEventListener('popstate', scheduleScan)

  scheduleScan()
  const observer = new MutationObserver(scheduleScan)
  observer.observe(document.body, { childList: true, subtree: true })
})()
