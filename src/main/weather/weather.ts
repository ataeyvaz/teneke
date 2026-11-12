import { z } from 'zod'

/** Current weather as shown in the title bar. */
export interface Weather {
  /** °C, rounded. */
  temperature: number
  /** WMO weather interpretation code (Open-Meteo `weather_code`). */
  code: number
}

/** Open-Meteo "current weather" request for a fixed place (no API key). */
export function weatherRequestUrl(latitude: number, longitude: number): string {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', latitude.toFixed(2))
  url.searchParams.set('longitude', longitude.toFixed(2))
  url.searchParams.set('current', 'temperature_2m,weather_code')
  url.searchParams.set('timezone', 'auto')
  return url.toString()
}

/** Only the fields we use; anything else in the answer is ignored. */
const responseSchema = z.object({
  current: z.object({
    temperature_2m: z.number().min(-100).max(100),
    weather_code: z.number().int().min(0).max(99)
  })
})

/** Validates the weather service's answer; null when it is not what we expect. */
export function parseWeatherResponse(raw: unknown): Weather | null {
  const parsed = responseSchema.safeParse(raw)
  if (!parsed.success) return null
  const temperature = Math.round(parsed.data.current.temperature_2m)
  return {
    // Avoid printing "-0°C".
    temperature: Object.is(temperature, -0) ? 0 : temperature,
    code: parsed.data.current.weather_code
  }
}

/** A symbol for a WMO weather code (https://open-meteo.com/en/docs, "WMO Weather interpretation codes"). */
export function weatherSymbol(code: number): string {
  if (code === 0) return '☀'
  if (code <= 2) return '🌤'
  if (code === 3) return '☁'
  if (code === 45 || code === 48) return '🌫'
  if (code >= 51 && code <= 67) return '🌧'
  if (code >= 71 && code <= 77) return '❄'
  if (code >= 80 && code <= 82) return '🌦'
  if (code === 85 || code === 86) return '🌨'
  if (code >= 95) return '⛈'
  return ''
}
