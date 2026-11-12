import type { Session } from 'electron'
import { z } from 'zod'
import type { WeatherPlace } from '@shared/settings'

/**
 * Place search for the title bar weather (settings panel). Only the typed
 * name is sent to Open-Meteo's free geocoding service (no key, no location);
 * the answer is validated before anything is shown.
 */

const TIMEOUT_MS = 8_000
const MAX_RESULTS = 8

export function geocodingUrl(query: string): string {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', query.trim())
  url.searchParams.set('count', String(MAX_RESULTS))
  url.searchParams.set('language', 'tr')
  url.searchParams.set('format', 'json')
  return url.toString()
}

const text = z.string().max(200)
const responseSchema = z.object({
  results: z
    .array(
      z.object({
        name: text,
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        admin1: text.optional(),
        country: text.optional()
      })
    )
    .max(50)
    .optional()
})

const clean = (value: string | undefined): string =>
  (value ?? '')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Turns the service's answer into places like "Kadıköy, İstanbul, Türkiye". */
export function parsePlaces(raw: unknown): WeatherPlace[] {
  const parsed = responseSchema.safeParse(raw)
  if (!parsed.success) return []
  const places: WeatherPlace[] = []
  for (const result of parsed.data.results ?? []) {
    const name = clean(result.name)
    if (name === '') continue
    const parts = [name]
    const region = clean(result.admin1)
    if (region !== '' && region !== name) parts.push(region)
    const country = clean(result.country)
    if (country !== '') parts.push(country)
    places.push({
      name: parts.join(', ').slice(0, 100),
      latitude: Math.round(result.latitude * 100) / 100,
      longitude: Math.round(result.longitude * 100) / 100
    })
    if (places.length === MAX_RESULTS) break
  }
  return places
}

/** Searches places by name; [] on any failure (logged). */
export async function searchPlaces(session: Session, query: string): Promise<WeatherPlace[]> {
  if (query.trim().length < 2) return []
  try {
    const response = await session.fetch(geocodingUrl(query), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: 'omit'
    })
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
    return parsePlaces(await response.json())
  } catch (error) {
    console.warn('[weather] Place search failed:', error)
    return []
  }
}
