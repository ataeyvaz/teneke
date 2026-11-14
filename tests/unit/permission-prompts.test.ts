import { describe, expect, it, vi } from 'vitest'
import { PERMISSION_BAR_HEIGHT, TAB_STRIP_HEIGHT, TOOLBAR_HEIGHT } from '../../src/shared/constants'
import { PERMISSION_ARM_MS, type SitePermissionDecision } from '../../src/shared/permissions'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { contentArea } from '../../src/main/app/window-layout'
import { permissionAnswerArgs } from '../../src/main/ipc/schemas'
import {
  MAX_SITE_LABEL_LENGTH,
  PermissionPrompts,
  acceptsAnswer,
  pickPrompt,
  promptView,
  siteLabel
} from '../../src/main/permissions/PermissionPrompts'
import { SitePermissions, type PermissionPrompt } from '../../src/main/permissions/SitePermissions'
import {
  PERMISSION_BUTTONS,
  permissionQuestion
} from '../../src/renderer/src/lib/permission-prompt'

const prompt = (id: number, tabId: number): PermissionPrompt => ({
  id,
  tabId,
  site: 'https://example.com',
  kinds: ['camera']
})

function memory(): {
  get: () => SitePermissionDecision | null
  set: () => void
} {
  return { get: () => null, set: () => undefined }
}

const NO_STORE = {
  get: () => null,
  set: () => undefined,
  remove: () => undefined,
  list: () => []
}

describe('siteLabel', () => {
  it('shows the host of an HTTPS site, with a non-default port', () => {
    expect(siteLabel('https://example.com')).toBe('example.com')
    expect(siteLabel('https://example.com:8443')).toBe('example.com:8443')
  })

  it('keeps the scheme of an unencrypted site', () => {
    expect(siteLabel('http://127.0.0.1:5000')).toBe('http://127.0.0.1:5000')
  })

  it('shows international names in their unambiguous (punycode) form', () => {
    // The first letter is a Cyrillic "a" that looks like the Latin one.
    expect(siteLabel(new URL('https://\u0430pple.com').origin)).toMatch(/^xn--/)
  })

  it('keeps the end of a very long name: whose site it is stays visible', () => {
    const label = siteLabel(`https://accounts.google.com.${'a'.repeat(60)}.evil.example`)
    expect(label).toHaveLength(MAX_SITE_LABEL_LENGTH)
    expect(label.startsWith('…')).toBe(true)
    expect(label.endsWith('.evil.example')).toBe(true)
  })

  it('has no name for anything that is not a website', () => {
    expect(siteLabel('file:///C:/x.html')).toBe('')
    expect(siteLabel('app://ui')).toBe('')
    expect(siteLabel('nonsense')).toBe('')
  })
})

describe('pickPrompt', () => {
  it('shows nothing when no visible tab has a question', () => {
    expect(pickPrompt([prompt(1, 10)], [11])).toBeNull()
    expect(pickPrompt([], [10])).toBeNull()
    expect(pickPrompt([prompt(1, 10)], [])).toBeNull()
  })

  it('prefers the active tab (first id), then the other visible tab', () => {
    const open = [prompt(1, 10), prompt(2, 11)]
    expect(pickPrompt(open, [11, 10])?.id).toBe(2)
    expect(pickPrompt(open, [12, 10])?.id).toBe(1)
  })
})

describe('promptView', () => {
  it('hands the UI a ready site name, never the tab', () => {
    expect(promptView(prompt(7, 10))).toEqual({ id: 7, site: 'example.com', kinds: ['camera'] })
  })
})

describe('acceptsAnswer', () => {
  const shown = { id: 3, shownAt: 1000 }

  it('accepts the question on screen once its buttons were usable', () => {
    expect(acceptsAnswer(shown, 3, 1000 + PERMISSION_ARM_MS)).toBe(true)
  })

  it('refuses an answer that comes too early', () => {
    expect(acceptsAnswer(shown, 3, 1000 + PERMISSION_ARM_MS - 1)).toBe(false)
  })

  it('refuses another question, or any answer while nothing is shown', () => {
    expect(acceptsAnswer(shown, 4, 9999)).toBe(false)
    expect(acceptsAnswer(null, 3, 9999)).toBe(false)
  })
})

describe('PermissionPrompts', () => {
  it('tells every window when a question opens and when it is answered', () => {
    const site = new SitePermissions(memory())
    const prompts = new PermissionPrompts(site, NO_STORE)
    const first = vi.fn()
    const second = vi.fn()
    prompts.subscribe(first)
    const unsubscribe = prompts.subscribe(second)

    const done = vi.fn()
    site.request(10, 'https://example.com', ['notifications'], done)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    const [open] = prompts.open()
    expect(open).toMatchObject({ tabId: 10, site: 'https://example.com', kinds: ['notifications'] })

    unsubscribe()
    expect(prompts.answer(open?.id ?? 0, 'allow-once')).toBe(true)
    expect(done).toHaveBeenCalledWith(true)
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(1)
    expect(prompts.open()).toEqual([])
  })

  it('a window that fails does not keep the others from updating', () => {
    const site = new SitePermissions(memory())
    const prompts = new PermissionPrompts(site, NO_STORE)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    prompts.subscribe(() => {
      throw new Error('window gone')
    })
    const other = vi.fn()
    prompts.subscribe(other)
    site.request(10, 'https://example.com', ['camera'], vi.fn())
    expect(other).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})

describe('contentArea with the question bar', () => {
  const WINDOW = { width: 1280, height: 800 }

  it('gives the bar its room at the top of the page area', () => {
    const plain = contentArea(WINDOW, DEFAULT_SETTINGS.layout)
    const withBar = contentArea(WINDOW, DEFAULT_SETTINGS.layout, PERMISSION_BAR_HEIGHT)
    expect(withBar).toEqual({
      ...plain,
      y: TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT + PERMISSION_BAR_HEIGHT,
      height: plain.height - PERMISSION_BAR_HEIGHT
    })
  })

  it('never produces a negative size in a tiny window', () => {
    const area = contentArea({ width: 100, height: 90 }, DEFAULT_SETTINGS.layout, 44)
    expect(area.height).toBe(0)
    expect(area.y).toBeLessThanOrEqual(90)
  })
})

describe('permissionAnswerArgs', () => {
  it('accepts a question id and one of the three answers', () => {
    for (const answer of ['allow-once', 'allow-always', 'deny']) {
      expect(permissionAnswerArgs.safeParse([1, answer]).success).toBe(true)
    }
  })

  it('rejects anything else', () => {
    const bad: unknown[][] = [
      [],
      [1],
      [1, 'allow'],
      [1, 'deny', 'https://example.com'],
      [0, 'deny'],
      [-1, 'deny'],
      [1.5, 'deny'],
      ['1', 'deny'],
      [{ id: 1 }, 'deny'],
      [1, { answer: 'deny' }]
    ]
    for (const args of bad) expect(permissionAnswerArgs.safeParse(args).success).toBe(false)
  })
})

describe('permissionQuestion', () => {
  it('names what the site wants', () => {
    expect(permissionQuestion(['camera'])).toBe('kameranı kullanmak istiyor')
    expect(permissionQuestion(['microphone'])).toBe('mikrofonunu kullanmak istiyor')
    expect(permissionQuestion(['notifications'])).toBe('sana bildirim göndermek istiyor')
    expect(permissionQuestion(['clipboard-read'])).toBe('panoya kopyaladıklarını okumak istiyor')
  })

  it('joins camera and microphone, in any order', () => {
    expect(permissionQuestion(['microphone', 'camera'])).toBe(
      'kameranı ve mikrofonunu kullanmak istiyor'
    )
  })

  it('never shows an empty question', () => {
    expect(permissionQuestion([])).toBe('bir izin istiyor')
  })

  it('offers exactly the three answers', () => {
    expect(PERMISSION_BUTTONS.map((button) => button.answer)).toEqual([
      'allow-once',
      'allow-always',
      'deny'
    ])
  })
})
