/**
 * Pure start page logic: which tiles show where, and how the user's changes
 * turn into a new arrangement. Every result is checked again by the main
 * process (the setting's schema) before it is stored. Unit tested.
 */

import type { StartPageSettings } from '@shared/settings'
import {
  CUSTOM_CATEGORY_ID,
  MAX_CUSTOM_SITES,
  MAX_PINNED_SITES,
  MAX_SITE_NAME_LENGTH,
  START_CATEGORIES
} from '@shared/start-sites'

export interface Tile {
  name: string
  url: string
  /** Built-in site id (bundled icon), or null for a site the user added. */
  iconId: string | null
}

export interface TileGroup {
  id: string
  name: string
  tiles: Tile[]
  collapsed: boolean
}

const BUILT_IN_TILES: Tile[] = START_CATEGORIES.flatMap((category) =>
  category.sites.map((site) => ({ name: site.name, url: site.url, iconId: site.id }))
)

/** The tile for an address: a built-in site, else a site the user added. */
export function tileFor(url: string, settings: StartPageSettings): Tile | null {
  const builtIn = BUILT_IN_TILES.find((tile) => tile.url === url)
  if (builtIn) return builtIn
  const custom = settings.customSites.find((site) => site.url === url)
  return custom ? { name: custom.name, url: custom.url, iconId: null } : null
}

/** "Sık kullanılanlar": pinned sites that still exist, in the user's order. */
export function pinnedTiles(settings: StartPageSettings): Tile[] {
  return settings.pinned
    .map((url) => tileFor(url, settings))
    .filter((tile) => tile !== null)
    .slice(0, MAX_PINNED_SITES)
}

/** Visible categories (built-in, then the user's own sites when there are any). */
export function visibleGroups(settings: StartPageSettings): TileGroup[] {
  const groups: TileGroup[] = START_CATEGORIES.map((category) => ({
    id: category.id,
    name: category.name,
    tiles: category.sites.map((site) => ({ name: site.name, url: site.url, iconId: site.id })),
    collapsed: settings.collapsedCategories.includes(category.id)
  }))
  if (settings.customSites.length > 0) {
    groups.push({
      id: CUSTOM_CATEGORY_ID,
      name: 'Eklediğim siteler',
      tiles: settings.customSites.map((site) => ({ name: site.name, url: site.url, iconId: null })),
      collapsed: settings.collapsedCategories.includes(CUSTOM_CATEGORY_ID)
    })
  }
  return groups.filter((group) => !settings.hiddenCategories.includes(group.id))
}

/** Names of the hidden categories (to bring them back). */
export function hiddenGroups(settings: StartPageSettings): { id: string; name: string }[] {
  const all = [
    ...START_CATEGORIES.map((category) => ({ id: category.id, name: category.name })),
    { id: CUSTOM_CATEGORY_ID, name: 'Eklediğim siteler' }
  ]
  return all.filter((group) => settings.hiddenCategories.includes(group.id))
}

export function isPinned(settings: StartPageSettings, url: string): boolean {
  return settings.pinned.includes(url)
}

/** True when another site can be pinned. */
export function canPin(settings: StartPageSettings): boolean {
  return settings.pinned.length < MAX_PINNED_SITES
}

/** Pins at the end, or unpins. Unchanged when pinning is full. */
export function togglePin(settings: StartPageSettings, url: string): StartPageSettings {
  if (isPinned(settings, url)) {
    return { ...settings, pinned: settings.pinned.filter((pinned) => pinned !== url) }
  }
  if (!canPin(settings)) return settings
  return { ...settings, pinned: [...settings.pinned, url] }
}

function toggleIn(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
}

export function toggleHidden(settings: StartPageSettings, id: string): StartPageSettings {
  return { ...settings, hiddenCategories: toggleIn(settings.hiddenCategories, id) }
}

export function toggleCollapsed(settings: StartPageSettings, id: string): StartPageSettings {
  return { ...settings, collapsedCategories: toggleIn(settings.collapsedCategories, id) }
}

export type AddSiteResult =
  { ok: true; settings: StartPageSettings } | { ok: false; message: string }

/**
 * Adds a site the user typed. The address stays as typed ("example.com"):
 * the main process turns it into a URL (or refuses a search).
 */
export function addCustomSite(
  settings: StartPageSettings,
  name: string,
  address: string
): AddSiteResult {
  const trimmedName = name.trim()
  const trimmedAddress = address.trim()
  if (trimmedName === '') return { ok: false, message: 'Bir ad yaz.' }
  if (trimmedName.length > MAX_SITE_NAME_LENGTH) {
    return { ok: false, message: `Ad en fazla ${String(MAX_SITE_NAME_LENGTH)} harf olabilir.` }
  }
  if (trimmedAddress === '') return { ok: false, message: 'Bir adres yaz.' }
  if (settings.customSites.length >= MAX_CUSTOM_SITES) {
    return { ok: false, message: `En fazla ${String(MAX_CUSTOM_SITES)} site eklenebilir.` }
  }
  return {
    ok: true,
    settings: {
      ...settings,
      customSites: [...settings.customSites, { name: trimmedName, url: trimmedAddress }]
    }
  }
}

/** Removes a site the user added (and unpins it). */
export function removeCustomSite(settings: StartPageSettings, url: string): StartPageSettings {
  return {
    ...settings,
    customSites: settings.customSites.filter((site) => site.url !== url),
    pinned: settings.pinned.filter((pinned) => pinned !== url)
  }
}

/** One letter standing in for a site without a bundled icon. */
export function tileLetter(name: string): string {
  const letter = name.match(/\p{L}|\p{N}/u)?.[0]
  return letter ? letter.toLocaleUpperCase('tr-TR') : '•'
}
