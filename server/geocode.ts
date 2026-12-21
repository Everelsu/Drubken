export interface GeocodeResult {
  label: string
  fullName: string
  lat: number
  lng: number
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: {
    name?: string
    street?: string
    housenumber?: string
    district?: string
    city?: string
    county?: string
    state?: string
    country?: string
    countrycode?: string
  }
}

function formatPhotonFeature(f: PhotonFeature): GeocodeResult | null {
  const coords = f.geometry?.coordinates
  if (!coords || coords.length < 2) return null
  const [lng, lat] = coords
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null

  const p = f.properties ?? {}
  const streetLine = [p.street, p.housenumber].filter(Boolean).join(', ')
  const primary =
    p.name && p.name !== p.street
      ? [p.name, streetLine].filter(Boolean).join(', ')
      : streetLine || p.name || ''
  const city = p.city || p.county || p.state || ''
  const label = [primary, city].filter(Boolean).join(', ') || p.country || `${lat.toFixed(5)}, ${lng.toFixed(5)}`
  const fullName = [primary, p.district, city, p.state, p.country]
    .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
    .join(', ')

  return { label, fullName: fullName || label, lat, lng }
}

export async function searchAddress(
  q: string,
  bias?: { lat: number; lng: number } | null,
): Promise<GeocodeResult[]> {
  const query = q.trim()
  if (query.length < 2) return []

  // 1. Primary: Photon (fast fuzzy autocomplete for Russian streets & places)
  try {
    const params = new URLSearchParams({ q: query, limit: '10' })
    if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)) {
      params.set('lat', bias.lat.toFixed(5))
      params.set('lon', bias.lng.toFixed(5))
    }
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      headers: { 'User-Agent': 'Drubken/0.1 (local-party-planner)' },
      signal: AbortSignal.timeout(4500),
    })
    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] }
      const features = data.features ?? []
      // Prefer RU/BY/KZ results first, deduplicate by label
      const sorted = [...features].sort((a, b) => {
        const score = (cc?: string) => (cc === 'RU' ? 0 : cc === 'BY' || cc === 'KZ' ? 1 : 2)
        return score(a.properties?.countrycode) - score(b.properties?.countrycode)
      })
      const seen = new Set<string>()
      const out: GeocodeResult[] = []
      for (const f of sorted) {
        const formatted = formatPhotonFeature(f)
        if (!formatted) continue
        const key = formatted.label.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        out.push(formatted)
        if (out.length >= 6) break
      }
      if (out.length > 0) return out
    }
  } catch {
    // fall through to Nominatim
  }

  // 2. Fallback: Nominatim
  try {
    const viewbox =
      bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)
        ? `&viewbox=${(bias.lng - 0.6).toFixed(4)},${(bias.lat + 0.4).toFixed(4)},${(bias.lng + 0.6).toFixed(4)},${(bias.lat - 0.4).toFixed(4)}`
        : ''
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&accept-language=ru&countrycodes=ru,by,kz${viewbox}&q=${encodeURIComponent(query)}`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Drubken/0.1 (local-party-planner)' },
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return []
    const data = (await res.json()) as Array<{
      display_name: string
      name?: string
      lat: string
      lon: string
      address?: Record<string, string>
    }>
    return data.map((item) => {
      const a = item.address ?? {}
      const place = item.name && item.name !== a.road ? item.name : ''
      const street = [a.road, a.house_number].filter(Boolean).join(', ')
      const city = a.city || a.town || a.village || a.suburb || ''
      const label = [place, street, city].filter(Boolean).join(', ') || item.display_name
      return {
        label,
        fullName: item.display_name,
        lat: Number(item.lat),
        lng: Number(item.lon),
      }
    })
  } catch {
    return []
  }
}

export async function reverseAddress(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return ''

  // 1. Primary: Nominatim (best house-number precision in Russia)
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&zoom=18&accept-language=ru&lat=${lat}&lon=${lng}`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Drubken/0.1 (local-party-planner)' },
      signal: AbortSignal.timeout(4500),
    })
    if (res.ok) {
      const item = (await res.json()) as {
        display_name?: string
        name?: string
        address?: Record<string, string>
      }
      const a = item.address ?? {}
      const street = [a.road || a.pedestrian || a.footway, a.house_number]
        .filter(Boolean)
        .join(', ')
      const place = item.name && item.name !== a.road ? item.name : ''
      const city = a.city || a.town || a.village || a.suburb || ''
      const label = [street || place, city].filter(Boolean).join(', ') || item.display_name || ''
      if (label) return label
    }
  } catch {
    // fall through to Photon reverse
  }

  // 2. Fallback: Photon reverse
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
      {
        headers: { 'User-Agent': 'Drubken/0.1 (local-party-planner)' },
        signal: AbortSignal.timeout(4500),
      },
    )
    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] }
      const first = data.features?.[0]
      if (first) {
        const formatted = formatPhotonFeature(first)
        if (formatted?.label) return formatted.label
      }
    }
  } catch {
    // ignore
  }

  return ''
}
