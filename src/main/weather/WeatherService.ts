import type { Session } from 'electron'
import { parseWeatherResponse, weatherRequestUrl, type Weather } from './weather'

/** How often the weather is refreshed. */
const REFRESH_MS = 30 * 60_000
/** Retry sooner after a failure (offline, service down). */
const RETRY_MS = 5 * 60_000
/** A reading older than this is not shown any more. */
const MAX_AGE_MS = 2 * 60 * 60_000
const REQUEST_TIMEOUT_MS = 10_000

type Listener = (weather: Weather | null) => void

/**
 * Fetches the current weather for one fixed place, in the background, from
 * the main process. Uses its own in-memory session (no cookies or cache shared
 * with websites). Only the place's coordinates are sent. Failures are logged
 * and simply leave the weather out of the title.
 */
export class WeatherService {
  private weather: Weather | null = null
  private fetchedAt = 0
  private timer: NodeJS.Timeout | null = null
  private readonly listeners = new Set<Listener>()

  constructor(
    private readonly session: Session,
    private readonly latitude: number,
    private readonly longitude: number
  ) {}

  /** Starts the refresh loop (once). */
  start(): void {
    if (this.timer !== null) return
    void this.refresh()
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.listeners.clear()
  }

  /** The latest reading, or null when there is none (or it is too old). */
  current(): Weather | null {
    if (this.weather && Date.now() - this.fetchedAt > MAX_AGE_MS) this.weather = null
    return this.weather
  }

  /** Calls `listener` whenever the reading changes. Returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private async refresh(): Promise<void> {
    let next = REFRESH_MS
    try {
      const response = await this.session.fetch(weatherRequestUrl(this.latitude, this.longitude), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        credentials: 'omit'
      })
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
      const weather = parseWeatherResponse(await response.json())
      if (!weather) throw new Error('Unexpected response format')
      this.weather = weather
      this.fetchedAt = Date.now()
    } catch (error) {
      console.warn('[weather] Could not update the weather:', error)
      next = RETRY_MS
    }
    this.notify()
    this.timer = setTimeout(() => {
      void this.refresh()
    }, next)
  }

  private notify(): void {
    const weather = this.current()
    for (const listener of this.listeners) listener(weather)
  }
}
