import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_MS,
  Updater,
  type UpdaterEngine
} from '../../src/main/updater/Updater'

function fakeEngine(): UpdaterEngine & {
  emit: (event: string, value: unknown) => void
  checks: number
  installs: [boolean | undefined, boolean | undefined][]
} {
  const listeners = new Map<string, ((value: never) => void)[]>()
  const engine = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowDowngrade: true,
    allowPrerelease: true,
    checks: 0,
    installs: [] as [boolean | undefined, boolean | undefined][],
    on(event: string, listener: (value: never) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
      return engine
    },
    emit(event: string, value: unknown) {
      for (const listener of listeners.get(event) ?? []) listener(value as never)
    },
    checkForUpdates() {
      engine.checks++
      return Promise.resolve(null)
    },
    quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean) {
      engine.installs.push([isSilent, isForceRunAfter])
    }
  }
  return engine
}

describe('Updater', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('downloads silently, installs on quit, never goes back or to test builds', () => {
    const engine = fakeEngine()
    new Updater(engine, { onReady: vi.fn() }).start()
    expect(engine).toMatchObject({
      autoDownload: true,
      autoInstallOnAppQuit: true,
      allowDowngrade: false,
      allowPrerelease: false
    })
  })

  it('checks a while after startup, then every few hours', () => {
    const engine = fakeEngine()
    const updater = new Updater(engine, { onReady: vi.fn() })
    updater.start()
    expect(engine.checks).toBe(0)
    vi.advanceTimersByTime(FIRST_CHECK_MS)
    expect(engine.checks).toBe(1)
    vi.advanceTimersByTime(CHECK_INTERVAL_MS)
    expect(engine.checks).toBe(2)
    updater.stop()
    vi.advanceTimersByTime(CHECK_INTERVAL_MS * 3)
    expect(engine.checks).toBe(2)
  })

  it('tells the windows when an update is ready and stops checking', () => {
    const engine = fakeEngine()
    const onReady = vi.fn()
    const updater = new Updater(engine, { onReady })
    updater.start()
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    engine.emit('update-downloaded', { version: '0.2.0' })
    expect(onReady).toHaveBeenCalledWith('0.2.0')
    expect(updater.readyVersion()).toBe('0.2.0')
    vi.advanceTimersByTime(FIRST_CHECK_MS + CHECK_INTERVAL_MS)
    expect(engine.checks).toBe(0)
  })

  it('"install now" only with an update ready: silent, and starts Teneke again', () => {
    const engine = fakeEngine()
    const updater = new Updater(engine, { onReady: vi.fn() })
    updater.start()
    expect(updater.installNow()).toBe(false)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    engine.emit('update-downloaded', { version: '0.2.0' })
    expect(updater.installNow()).toBe(true)
    expect(engine.installs).toEqual([[true, true]])
  })

  it('a failed check is logged and tried again later', () => {
    const engine = fakeEngine()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    new Updater(engine, { onReady: vi.fn() }).start()
    engine.emit('error', new Error('offline'))
    expect(warn).toHaveBeenCalled()
    vi.advanceTimersByTime(FIRST_CHECK_MS + CHECK_INTERVAL_MS)
    expect(engine.checks).toBe(2)
  })
})
