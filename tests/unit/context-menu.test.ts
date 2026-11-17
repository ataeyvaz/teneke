import { describe, expect, it, vi } from 'vitest'
import {
  buildContextMenu,
  isWebUrl,
  type ContextMenuActions,
  type ContextMenuInput
} from '../../src/main/app/context-menu'

const base: ContextMenuInput = {
  isEditable: false,
  selectionText: '',
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  misspelledWord: '',
  dictionarySuggestions: [],
  editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true }
}

function actions(overrides: Partial<ContextMenuActions> = {}): ContextMenuActions {
  return {
    canGoBack: true,
    canGoForward: false,
    goBack: vi.fn(),
    goForward: vi.fn(),
    reload: vi.fn(),
    copyText: vi.fn(),
    saveImage: vi.fn(),
    ...overrides
  }
}

const labels = (input: Partial<ContextMenuInput>, a = actions()): (string | undefined)[] =>
  buildContextMenu({ ...base, ...input }, a).map((item) =>
    item.type === 'separator' ? '---' : item.label
  )

describe('isWebUrl', () => {
  it.each(['https://a.com/x.png', 'http://127.0.0.1:8080/'])('accepts %s', (url) => {
    expect(isWebUrl(url)).toBe(true)
  })
  it.each([
    'javascript:alert(1)',
    'file:///C:/x',
    'data:image/png;base64,AA',
    'blob:https://a/b',
    '',
    'x'
  ])('rejects %s', (url) => {
    expect(isWebUrl(url)).toBe(false)
  })
})

describe('context menu', () => {
  it('shows navigation on a plain page, with disabled entries when impossible', () => {
    const items = buildContextMenu(base, actions())
    expect(items.map((i) => i.label)).toEqual(['Geri', 'İleri', 'Yenile'])
    expect(items[0]?.enabled).toBe(true)
    expect(items[1]?.enabled).toBe(false)
  })

  it('offers copy for a text selection', () => {
    expect(
      labels({ selectionText: 'merhaba', editFlags: { ...base.editFlags, canCopy: true } })
    ).toEqual(['Kopyala'])
  })

  it('offers edit commands in editable fields', () => {
    expect(labels({ isEditable: true })).toEqual(['Kes', 'Kopyala', 'Yapıştır', 'Tümünü seç'])
  })

  it('offers link and image items only for web addresses', () => {
    expect(labels({ linkURL: 'https://a.com/' })).toEqual(['Bağlantı adresini kopyala'])
    expect(labels({ linkURL: 'javascript:alert(1)' })).toEqual(['Geri', 'İleri', 'Yenile'])
    expect(labels({ mediaType: 'image', srcURL: 'https://a.com/x.png' })).toEqual([
      'Resmi farklı kaydet…',
      'Resim adresini kopyala'
    ])
    expect(labels({ mediaType: 'image', srcURL: 'data:image/png;base64,AA' })).toEqual([
      'Geri',
      'İleri',
      'Yenile'
    ])
  })

  it('separates groups', () => {
    expect(
      labels({ linkURL: 'https://a.com/', mediaType: 'image', srcURL: 'https://a.com/x.png' })
    ).toEqual([
      'Bağlantı adresini kopyala',
      '---',
      'Resmi farklı kaydet…',
      'Resim adresini kopyala'
    ])
  })

  it('offers "open in new tab" for web links when tabs are available', () => {
    const open = vi.fn()
    const a = actions({ openLinkInNewTab: open })
    const items = buildContextMenu({ ...base, linkURL: 'https://a.com/x' }, a)
    expect(items.map((i) => i.label)).toEqual([
      'Bağlantıyı yeni sekmede aç',
      'Bağlantı adresini kopyala'
    ])
    ;(items[0]?.click as () => void)()
    expect(open).toHaveBeenCalledWith('https://a.com/x')
    expect(labels({ linkURL: 'javascript:alert(1)' }, a)).toEqual(['Geri', 'İleri', 'Yenile'])
  })

  it('wires clicks to the browser actions', () => {
    const a = actions()
    const items = buildContextMenu({ ...base, linkURL: 'https://a.com/' }, a)
    ;(items[0]?.click as () => void)()
    expect(a.copyText).toHaveBeenCalledWith('https://a.com/')
    const nav = buildContextMenu(base, a)
    ;(nav[2]?.click as () => void)()
    expect(a.reload).toHaveBeenCalled()
  })
})

describe('spelling suggestions', () => {
  const misspelled: Partial<ContextMenuInput> = {
    isEditable: true,
    misspelledWord: 'evdee',
    dictionarySuggestions: ['evde', 'evden', 'evdeş', 'evdeşe', 'evle', 'evet']
  }

  it('come first, at most five, then "Sözlüğe ekle", then the edit items', () => {
    const replace = vi.fn()
    const add = vi.fn()
    const items = buildContextMenu(
      { ...base, ...misspelled },
      actions({ replaceMisspelling: replace, addToDictionary: add })
    )
    const shown = items.map((item) => (item.type === 'separator' ? '---' : item.label))
    expect(shown).toEqual([
      'evde',
      'evden',
      'evdeş',
      'evdeşe',
      'evle',
      'Sözlüğe ekle',
      '---',
      'Kes',
      'Kopyala',
      'Yapıştır',
      'Tümünü seç'
    ])
    items[1]?.click?.(undefined as never, undefined, undefined as never)
    expect(replace).toHaveBeenCalledWith('evden')
    items[5]?.click?.(undefined as never, undefined, undefined as never)
    expect(add).toHaveBeenCalledWith('evdee')
  })

  it('"Öneri yok" when the checker has none; no "Sözlüğe ekle" in a private window', () => {
    expect(
      labels(
        { ...misspelled, dictionarySuggestions: [] },
        actions({ replaceMisspelling: vi.fn() })
      ).slice(0, 2)
    ).toEqual(['Öneri yok', '---'])
  })

  it('nothing about spelling outside text boxes or without the action', () => {
    expect(labels({ ...misspelled, isEditable: false })).not.toContain('evde')
    expect(labels(misspelled)).not.toContain('evde')
  })
})

describe('dark mode for this site', () => {
  it('offers to turn it on or off in the plain page menu', () => {
    const toggle = vi.fn()
    expect(labels({}, actions({ siteDarkMode: { dark: false, toggle } }))).toContain(
      'Bu sitede karanlık modu aç'
    )
    const items = buildContextMenu(base, actions({ siteDarkMode: { dark: true, toggle } }))
    const item = items.find((entry) => entry.label === 'Bu sitede karanlık modu kapat')
    expect(item?.click).toBe(toggle)
  })

  it('is not offered on links or text boxes', () => {
    const a = actions({ siteDarkMode: { dark: false, toggle: vi.fn() } })
    expect(labels({ linkURL: 'https://a.com/' }, a)).not.toContain('Bu sitede karanlık modu aç')
    expect(labels({ isEditable: true }, a)).not.toContain('Bu sitede karanlık modu aç')
  })
})
