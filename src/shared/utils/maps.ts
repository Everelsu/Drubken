export interface MapAppLink {
  id: 'yandex-maps' | 'yandex-navi' | '2gis' | 'google'
  label: string
  href: string
  external: boolean
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
}

export function buildMapLinks(
  address: string,
  lat: number | null,
  lng: number | null,
): MapAppLink[] {
  const hasCoords =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)

  const trimmed = address.trim()
  if (!hasCoords && !trimmed) return []

  const mobile = isMobileDevice()

  if (hasCoords) {
    const latStr = lat.toFixed(6)
    const lngStr = lng.toFixed(6)
    return [
      {
        id: 'yandex-maps',
        label: 'Яндекс Карты',
        href: `https://yandex.ru/maps/?pt=${lngStr},${latStr}&z=16&l=map`,
        external: true,
      },
      {
        id: 'yandex-navi',
        label: 'Навигатор',
        href: mobile
          ? `yandexnavi://build_route_on_map?lat_to=${latStr}&lon_to=${lngStr}`
          : `https://yandex.ru/maps/?rtext=~${latStr},${lngStr}&rtt=auto`,
        external: !mobile,
      },
      {
        id: '2gis',
        label: '2ГИС',
        href: `https://2gis.ru/geo/${lngStr},${latStr}`,
        external: true,
      },
      {
        id: 'google',
        label: 'Google',
        href: `https://www.google.com/maps/search/?api=1&query=${latStr},${lngStr}`,
        external: true,
      },
    ]
  }

  const encoded = encodeURIComponent(trimmed)
  return [
    {
      id: 'yandex-maps',
      label: 'Яндекс Карты',
      href: `https://yandex.ru/maps/?text=${encoded}`,
      external: true,
    },
    {
      id: '2gis',
      label: '2ГИС',
      href: `https://2gis.ru/search/${encoded}`,
      external: true,
    },
    {
      id: 'google',
      label: 'Google',
      href: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
      external: true,
    },
  ]
}
