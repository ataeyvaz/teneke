import type { MenuItemConstructorOptions } from 'electron'

/** The parts of Electron's context-menu params we use (keeps this testable). */
export interface ContextMenuInput {
  isEditable: boolean
  selectionText: string
  linkURL: string
  srcURL: string
  mediaType: string
  /** The misspelled word under the click ('' when none). */
  misspelledWord: string
  /** The spell checker's suggestions for it. */
  dictionarySuggestions: string[]
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean }
}

export interface ContextMenuActions {
  canGoBack: boolean
  canGoForward: boolean
  goBack: () => void
  goForward: () => void
  reload: () => void
  copyText: (text: string) => void
  saveImage: (url: string) => void
  /** Omitted where tabs make no sense (the browser UI's own menu). */
  openLinkInNewTab?: (url: string) => void
  /** Ad blocker state of this page's site, with an on/off switch (web pages only). */
  siteAdBlock?: { blocked: boolean; toggle: () => void }
  /** Fire button: whether this page's site is protected, with a switch (normal windows only). */
  siteFireproof?: { protected: boolean; toggle: () => void }
  /** Dark mode for websites: whether this site is shown dark, with a switch (normal windows only). */
  siteDarkMode?: { dark: boolean; toggle: () => void }
  /** Spelling: replace the misspelled word with a suggestion. */
  replaceMisspelling?: (word: string) => void
  /** Spelling: never mark this word again (omitted where it cannot be kept: private windows). */
  addToDictionary?: (word: string) => void
  /** "Sayfada bul" and "Yazdır" (web pages only). */
  findInPage?: () => void
  /** Reader mode with reading aloud (web pages only). */
  readerMode?: () => void
  print?: () => void
}

/** Only plain web addresses may be copied or downloaded from a page menu. */
export function isWebUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' }

/** Spelling suggestions shown at most (like Chrome). */
export const MAX_SUGGESTIONS = 5

/**
 * Builds the right-click menu. Page content never defines menu items: the
 * items depend only on what was clicked (link, image, editable field,
 * selection) and call back into the browser through `actions`.
 */
export function buildContextMenu(
  input: ContextMenuInput,
  actions: ContextMenuActions
): MenuItemConstructorOptions[] {
  const sections: MenuItemConstructorOptions[][] = []

  if (isWebUrl(input.linkURL)) {
    const linkItems: MenuItemConstructorOptions[] = []
    const openInNewTab = actions.openLinkInNewTab
    if (openInNewTab) {
      linkItems.push({
        label: 'Bağlantıyı yeni sekmede aç',
        click: () => {
          openInNewTab(input.linkURL)
        }
      })
    }
    linkItems.push({
      label: 'Bağlantı adresini kopyala',
      click: () => {
        actions.copyText(input.linkURL)
      }
    })
    sections.push(linkItems)
  }

  if (input.mediaType === 'image' && isWebUrl(input.srcURL)) {
    sections.push([
      {
        label: 'Resmi farklı kaydet…',
        click: () => {
          actions.saveImage(input.srcURL)
        }
      },
      {
        label: 'Resim adresini kopyala',
        click: () => {
          actions.copyText(input.srcURL)
        }
      }
    ])
  }

  // Spelling: suggestions for the word under the click come first.
  const replace = actions.replaceMisspelling
  if (input.isEditable && input.misspelledWord !== '' && replace) {
    const spelling: MenuItemConstructorOptions[] = input.dictionarySuggestions
      .slice(0, MAX_SUGGESTIONS)
      .map((suggestion) => ({
        label: suggestion,
        click: () => {
          replace(suggestion)
        }
      }))
    if (spelling.length === 0) spelling.push({ label: 'Öneri yok', enabled: false })
    const addWord = actions.addToDictionary
    if (addWord) {
      spelling.push({
        label: 'Sözlüğe ekle',
        click: () => {
          addWord(input.misspelledWord)
        }
      })
    }
    sections.push(spelling)
  }

  const flags = input.editFlags
  if (input.isEditable) {
    sections.push([
      { role: 'cut', label: 'Kes', enabled: flags.canCut },
      { role: 'copy', label: 'Kopyala', enabled: flags.canCopy },
      { role: 'paste', label: 'Yapıştır', enabled: flags.canPaste },
      { role: 'selectAll', label: 'Tümünü seç', enabled: flags.canSelectAll }
    ])
  } else if (input.selectionText.trim() !== '') {
    sections.push([{ role: 'copy', label: 'Kopyala', enabled: flags.canCopy }])
  }

  // Plain page area: navigation shortcuts.
  if (sections.length === 0) {
    sections.push([
      { label: 'Geri', enabled: actions.canGoBack, click: actions.goBack },
      { label: 'İleri', enabled: actions.canGoForward, click: actions.goForward },
      { label: 'Yenile', click: actions.reload }
    ])
    const tools: MenuItemConstructorOptions[] = []
    if (actions.findInPage)
      tools.push({ label: 'Sayfada bul… (Ctrl+F)', click: actions.findInPage })
    if (actions.print) tools.push({ label: 'Yazdır… (Ctrl+P)', click: actions.print })
    if (actions.readerMode) {
      tools.push({ label: 'Okuma modu ve sesli okuma (F9)', click: actions.readerMode })
    }
    if (tools.length > 0) sections.push(tools)
    const siteItems: MenuItemConstructorOptions[] = []
    const darkMode = actions.siteDarkMode
    if (darkMode) {
      siteItems.push({
        label: darkMode.dark ? 'Bu sitede karanlık modu kapat' : 'Bu sitede karanlık modu aç',
        click: darkMode.toggle
      })
    }
    const adBlock = actions.siteAdBlock
    if (adBlock) {
      siteItems.push({
        label: adBlock.blocked
          ? 'Bu sitede reklam engelleyiciyi kapat'
          : 'Bu sitede reklam engelleyiciyi aç',
        click: adBlock.toggle
      })
    }
    const fireproof = actions.siteFireproof
    if (fireproof) {
      siteItems.push({
        label: fireproof.protected
          ? 'Bu sitenin yangın korumasını kaldır'
          : 'Bu siteyi yangından koru',
        click: fireproof.toggle
      })
    }
    if (siteItems.length > 0) sections.push(siteItems)
  }

  return sections.flatMap((section, index) => (index === 0 ? section : [SEPARATOR, ...section]))
}
