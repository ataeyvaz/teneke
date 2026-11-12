import { weatherSymbol, type Weather } from '../weather/weather'

export interface TitleParts {
  motto: string
  now: Date
  /** Place name shown with the weather. */
  place: string
  /** Null while unknown (offline, service down): the weather part is left out. */
  weather: Weather | null
  /** Title of the active page; may be empty. */
  pageTitle: string
}

/** "14:32" in the computer's own time zone. */
export function formatClock(now: Date): string {
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

/**
 * Window title: "Bana ne abi, en büyük Beşiktaş · 14:32 · İstanbul 12°C ☀ — Page".
 * The page title stays at the end so the taskbar and Alt+Tab still show
 * which page is open.
 */
export function buildWindowTitle(parts: TitleParts): string {
  const sections = [parts.motto, formatClock(parts.now)]
  if (parts.weather) {
    const symbol = weatherSymbol(parts.weather.code)
    const weather = `${parts.place} ${String(parts.weather.temperature)}°C`
    sections.push(symbol === '' ? weather : `${weather} ${symbol}`)
  }
  const title = sections.join(' · ')
  const pageTitle = parts.pageTitle.trim()
  return pageTitle === '' ? title : `${title} — ${pageTitle}`
}

/** Milliseconds until the next full minute (so the clock flips on time). */
export function msUntilNextMinute(now: Date): number {
  return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds())
}
