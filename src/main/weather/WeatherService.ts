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
  private running = false
  /** Bumped by every refresh and by stop(): late answers of older ones are dropped. */
  private generation = 0
  private readonly listeners = new Set<Listener>()

  constructor(
    private readonly session: Session,
    private latitude: number,
    private longitude: number
  ) {}

  /** The user picked another place: forget the old reading and fetch at once. */
  setPlace(latitude: number, longitude: number): void {
    if (latitude === this.latitude && longitude === this.longitude) return
    this.latitude = latitude
    this.longitude = longitude
    this.weather = null
    this.notify()
    if (!this.running) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    void this.refresh()
  }

  /** Starts the refresh loop (once). */
  start(): void {
    if (this.running) return
    this.running = true
    void this.refresh()
  }

  /** "Hava durumunu göster" off: no more requests until start() again. */
  pause(): void {
    this.running = false
    this.generation++
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  stop(): void {
    this.pause()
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
    // A newer refresh (another place was picked) makes this one obsolete.
    const generation = ++this.generation
    let next = REFRESH_MS
    try {
      const response = await this.session.fetch(weatherRequestUrl(this.latitude, this.longitude), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        credentials: 'omit'
      })
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
      const weather = parseWeatherResponse(await response.json())
      if (!weather) throw new Error('Unexpected response format')
      if (generation !== this.generation) return
      this.weather = weather
      this.fetchedAt = Date.now()
    } catch (error) {
      if (generation !== this.generation) return
      console.warn('[weather] Could not update the weather:', error)
      next = RETRY_MS
    }
    if (!this.running) return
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
