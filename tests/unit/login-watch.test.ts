import { describe, expect, it } from 'vitest'
import {
  FILLED_PASSWORD_CHECK,
  LOGIN_WINDOW_MS,
  loginSite,
  shouldSuggest,
  startsLoginCheck
} from '../../src/main/fire/login-watch'
import { LoginWatcher, type WatchedContents } from '../../src/main/fire/LoginWatcher'

describe('loginSite', () => {
  it('the name a login belongs to', () => {
    expect(loginSite('accounts.google.com')).toBe('google.com')
    expect(loginSite('www.github.com')).toBe('github.com')
    expect(loginSite('github.com')).toBe('github.com')
    expect(loginSite('giris.turkiye.gov.tr')).toBe('turkiye.gov.tr')
    expect(loginSite('www.hepsiburada.com.tr')).toBe('hepsiburada.com.tr')
    expect(loginSite('login.bbc.co.uk')).toBe('bbc.co.uk')
  })

  it('no site for IP addresses and plain names', () => {
    expect(loginSite('127.0.0.1')).toBeNull()
    expect(loginSite('localhost')).toBeNull()
    expect(loginSite('')).toBeNull()
  })
})

describe('shouldSuggest', () => {
  it('not for protected or declined sites', () => {
    expect(shouldSuggest('google.com', [], [])).toBe(true)
    expect(shouldSuggest('google.com', ['mail.google.com'], [])).toBe(false)
    expect(shouldSuggest('google.com', [], ['google.com'])).toBe(false)
  })
})

describe('startsLoginCheck', () => {
  it('a click or Enter', () => {
    expect(startsLoginCheck('mouseDown', undefined)).toBe(true)
    expect(startsLoginCheck('gestureTap', undefined)).toBe(true)
    expect(startsLoginCheck('rawKeyDown', 'Enter')).toBe(true)
    expect(startsLoginCheck('keyDown', 'Enter')).toBe(true)
    expect(startsLoginCheck('char', 'Enter')).toBe(false)
    expect(startsLoginCheck('rawKeyDown', 'a')).toBe(false)
    expect(startsLoginCheck('keyDown', 'a')).toBe(false)
    expect(startsLoginCheck('mouseUp', undefined)).toBe(false)
  })
})

describe('FILLED_PASSWORD_CHECK', () => {
  it('only asks whether a password field is filled, never returns its value', () => {
    expect(FILLED_PASSWORD_CHECK).toContain('input[type="password"]')
    expect(FILLED_PASSWORD_CHECK).not.toMatch(/return field|return .*value/)
  })
})

/** A page whose password check answers when the test says so. */
function fakePage(url = 'https://accounts.example.com/login') {
  const listeners = new Map<string, Set<() => void>>()
  const answers: ((value: unknown) => void)[] = []
  let destroyed = false
  const contents = {
    id: 7,
    isDestroyed: () => destroyed,
    getURL: () => url,
    executeJavaScriptInIsolatedWorld: () =>
      new Promise<unknown>((resolve) => {
        answers.push(resolve)
      }),
    on: (name: string, listener: () => void) => {
      const set = listeners.get(name) ?? new Set()
      set.add(listener)
      listeners.set(name, set)
      return contents
    },
    off: (name: string, listener: () => void) => {
      listeners.get(name)?.delete(listener)
      return contents
    }
  }
  const emit = (name: string): void => {
    for (const listener of [...(listeners.get(name) ?? [])]) listener()
  }
  return {
    contents: contents as unknown as WatchedContents,
    answer: async (value: unknown): Promise<void> => {
      answers.shift()?.(value)
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
    emit,
    destroy: () => {
      destroyed = true
      emit('destroyed')
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  }
}

describe('LoginWatcher', () => {
  const setup = (allowed = true) => {
    let time = 1_000
    const suggested: string[] = []
    const watcher = new LoginWatcher({
      shouldSuggest: () => allowed,
      onSuggest: (site) => suggested.push(site),
      now: () => time
    })
    return { watcher, suggested, advance: (ms: number) => (time += ms) }
  }

  it('a filled password and then a new page: suggested once', async () => {
    const { watcher, suggested } = setup()
    const page = fakePage()
    watcher.check(page.contents)
    await page.answer(true)
    page.emit('did-navigate')
    page.emit('did-navigate')
    expect(suggested).toEqual(['example.com'])
    expect(page.listenerCount()).toBe(0)
  })

  it('the page moved on before it answered (a form sent with Enter)', async () => {
    const { watcher, suggested } = setup()
    const page = fakePage()
    watcher.check(page.contents)
    page.emit('did-navigate')
    expect(suggested).toEqual([])
    await page.answer(true)
    expect(suggested).toEqual(['example.com'])
    expect(page.listenerCount()).toBe(0)
  })

  it('an empty password, a non-true answer or a failed check: nothing', async () => {
    const { watcher, suggested } = setup()
    const page = fakePage()
    watcher.check(page.contents)
    page.emit('did-navigate')
    await page.answer(false)
    watcher.check(page.contents)
    await page.answer('true')
    page.emit('did-navigate')
    expect(suggested).toEqual([])
    expect(page.listenerCount()).toBe(0)
  })

  it('too late, a closed page, or a site that may not be suggested: nothing', async () => {
    const late = setup()
    const page = fakePage()
    late.watcher.check(page.contents)
    await page.answer(true)
    late.advance(LOGIN_WINDOW_MS + 1)
    page.emit('did-navigate-in-page')
    expect(late.suggested).toEqual([])

    const closed = setup()
    const other = fakePage()
    closed.watcher.check(other.contents)
    await other.answer(true)
    other.destroy()
    other.emit('did-navigate')
    expect(closed.suggested).toEqual([])
    expect(other.listenerCount()).toBe(0)

    const denied = setup(false)
    const third = fakePage()
    denied.watcher.check(third.contents)
    expect(third.listenerCount()).toBe(0)
  })

  it('no check for addresses that are not web pages', () => {
    const { watcher } = setup()
    const page = fakePage('app://teneke/settings')
    watcher.check(page.contents)
    expect(page.listenerCount()).toBe(0)
  })
})
