const accountEl = document.getElementById('account')
const roomsContainer = document.getElementById('rooms-container')
const cartSection = document.getElementById('cart-section')
const cartListEl = document.getElementById('cart-list')
const cartCountEl = document.getElementById('cart-count')
const cartStoresEl = document.getElementById('cart-stores')
const cartTotalEl = document.getElementById('cart-total')
const openRow = document.getElementById('open-row')
const openRoomLink = document.getElementById('open-room-link')
const manualForm = document.getElementById('manual-form')
const roomUrlInput = document.getElementById('room-url')
const statusEl = document.getElementById('status')

function formatRub(n) {
  return `${new Intl.NumberFormat('ru-RU').format(Math.round(n || 0))} ₽`
}

function loadRoomCart(code) {
  if (!code) {
    cartSection.style.display = 'none'
    return
  }
  cartSection.style.display = 'block'
  cartListEl.innerHTML = '<div class="cart-row"><span class="cart-right">Загрузка...</span></div>'

  chrome.runtime.sendMessage({ type: 'GET_ROOM_SNAPSHOT', code }, (res) => {
    const items = res?.snapshot?.items || []
    if (items.length === 0) {
      cartCountEl.textContent = '0'
      cartListEl.innerHTML = '<div class="cart-row"><span class="cart-right">Пока пусто</span></div>'
      cartStoresEl.textContent = ''
      cartTotalEl.textContent = '0 ₽'
      return
    }

    const approved = items.filter((i) => i.status !== 'proposed')
    const proposed = items.filter((i) => i.status === 'proposed')
    const ordered = [...approved, ...proposed]

    cartCountEl.textContent =
      proposed.length > 0 ? `${approved.length} + ${proposed.length} предл.` : String(approved.length)

    cartListEl.innerHTML = ''
    let total = 0
    const counts = { kb: 0, bristol: 0, pyaterochka: 0 }

    for (const item of ordered) {
      const lineTotal = (Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1)
      if (item.status !== 'proposed') {
        total += lineTotal
        if (counts[item.store] !== undefined) counts[item.store] += 1
      }

      const row = document.createElement('div')
      row.className = `cart-row${item.purchased ? ' purchased' : ''}`

      const left = document.createElement('div')
      left.className = 'cart-left'

      const dot = document.createElement('span')
      dot.className = `store-dot dot-${item.store || 'other'}`

      const title = document.createElement('span')
      title.className = 'cart-title'
      title.textContent = item.title
      title.title = item.title

      left.appendChild(dot)
      left.appendChild(title)

      if (item.status === 'proposed') {
        const tag = document.createElement('span')
        tag.className = 'cart-tag'
        tag.textContent = 'предл.'
        left.appendChild(tag)
      }

      const right = document.createElement('span')
      right.className = 'cart-right mono'
      const qtyPart = item.quantity > 1 ? `${item.quantity}× ` : ''
      right.textContent = lineTotal > 0 ? `${qtyPart}${formatRub(lineTotal)}` : `${item.quantity} шт`

      row.appendChild(left)
      row.appendChild(right)
      cartListEl.appendChild(row)
    }

    const storeSummary = [
      counts.kb ? `КБ ${counts.kb}` : '',
      counts.bristol ? `Бр ${counts.bristol}` : '',
      counts.pyaterochka ? `5ка ${counts.pyaterochka}` : '',
    ]
      .filter(Boolean)
      .join(' · ')

    cartStoresEl.textContent = storeSummary
    cartTotalEl.textContent = formatRub(total)
  })
}

function renderState(state) {
  const activeCode = state?.activeCode || ''
  const activeSession = activeCode ? state?.sessions?.[activeCode] : null
  const displayName = state?.profile?.name || activeSession?.name || ''

  accountEl.textContent = displayName || 'Не авторизован'

  const rooms = state?.rooms || []

  if (rooms.length === 0) {
    roomsContainer.innerHTML =
      '<div class="empty-box">Открой любую комнату в Drubken — аккаунт и список комнат подхватятся сами.</div>'
    cartSection.style.display = 'none'
    openRow.style.display = 'none'
    return
  }

  const list = document.createElement('div')
  list.className = 'room-list'
  for (const room of rooms) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `room-item${room.code === activeCode ? ' active' : ''}`
    btn.innerHTML = `<span class="room-name"></span><span class="room-code mono">/p/${room.code}</span>`
    btn.firstElementChild.textContent = room.title || room.code
    btn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'SET_ACTIVE_ROOM', code: room.code }, (res) => {
        if (res?.state) renderState(res.state)
      })
    })
    list.appendChild(btn)
  }
  roomsContainer.innerHTML = ''
  roomsContainer.appendChild(list)

  if (state.serverUrl && activeCode) {
    openRoomLink.href = `${state.serverUrl.replace(/\/+$/, '')}/p/${activeCode}`
    openRow.style.display = 'flex'
    loadRoomCart(activeCode)
  } else {
    openRow.style.display = 'none'
    cartSection.style.display = 'none'
  }
}

chrome.runtime.sendMessage({ type: 'GET_STATE' }, (res) => {
  renderState(res?.state || null)
})

manualForm.addEventListener('submit', (e) => {
  e.preventDefault()
  const raw = roomUrlInput.value.trim()
  try {
    const parsed = new URL(raw)
    const match = parsed.pathname.match(/\/p\/([a-z0-9]+)/i)
    if (!match) {
      statusEl.style.color = '#dc5b62'
      statusEl.textContent = 'Нужна ссылка вида .../p/abc123'
      return
    }
    chrome.runtime.sendMessage(
      {
        type: 'ADD_MANUAL_ROOM',
        payload: {
          serverUrl: parsed.origin,
          code: match[1].toLowerCase(),
          name: '',
        },
      },
      (res) => {
        if (res?.state) renderState(res.state)
        roomUrlInput.value = ''
        statusEl.style.color = '#4cc38a'
        statusEl.textContent = 'Подключено'
      },
    )
  } catch {
    statusEl.style.color = '#dc5b62'
    statusEl.textContent = 'Некорректная ссылка'
  }
})
