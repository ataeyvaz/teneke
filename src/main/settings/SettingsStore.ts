import { DEFAULT_SETTINGS, type Settings, type SettingKey } from '@shared/settings'
import type { Database } from '../storage/database'
import { isSettingKey, parseSetting } from './settings-schema'

type Listener = (settings: Settings, changed: SettingKey) => void

/**
 * The user's settings, kept in SQLite (table `settings`, one JSON value per
 * key). Every value is validated when read and when written; a damaged or
 * outdated stored value is replaced by its default (and logged) instead of
 * breaking the browser.
 */
export class SettingsStore {
  private current: Settings
  private readonly listeners = new Set<Listener>()

  constructor(private readonly db: Database) {
    this.current = this.load()
  }

  /** A copy of all current settings. */
  get(): Settings {
    return structuredClone(this.current)
  }

  /**
   * Changes one setting. `value` is untrusted (it may come from the UI over
   * IPC): it is validated, stored, and every subscriber is told.
   * Returns false (and changes nothing) when the value is not acceptable.
   */
  set(key: SettingKey, value: unknown): boolean {
    const parsed = parseSetting(key, value)
    if (!parsed.ok) {
      console.warn(`[settings] Rejected invalid value for "${key}"`)
      return false
    }
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(key, JSON.stringify(parsed.value))
    this.current = { ...this.current, [key]: parsed.value }
    const snapshot = this.get()
    for (const listener of this.listeners) listener(snapshot, key)
    return true
  }

  /** Calls `listener` after every change. Returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private load(): Settings {
    const settings: Settings = structuredClone(DEFAULT_SETTINGS)
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as {
      key: unknown
      value: unknown
    }[]
    for (const row of rows) {
      if (!isSettingKey(row.key)) continue // from a newer/older version: ignore
      const key = row.key
      let value: unknown
      try {
        value = typeof row.value === 'string' ? JSON.parse(row.value) : undefined
      } catch {
        value = undefined
      }
      const parsed = parseSetting(key, value)
      if (!parsed.ok) {
        console.warn(`[settings] Stored value for "${key}" is invalid; using the default`)
        continue
      }
      Object.assign(settings, { [key]: parsed.value })
    }
    return settings
  }
}
