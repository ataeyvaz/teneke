import { useCallback, useEffect, useRef, useState } from 'react'
import type { StartPageSettings } from '@shared/settings'
import { MAX_PINNED_SITES, MAX_SITE_NAME_LENGTH } from '@shared/start-sites'
import {
  addCustomSite,
  canPin,
  hiddenGroups,
  isPinned,
  pinnedTiles,
  removeCustomSite,
  tileLetter,
  toggleCollapsed,
  toggleHidden,
  togglePin,
  visibleGroups,
  type Tile
} from '../lib/start-page'
import { run } from '../lib/ipc'
import logoUrl from '../assets/logo/icon.svg'

/**
 * Icons of the built-in sites, bundled with the app (downloaded once by
 * scripts/fetch-start-icons.mjs): opening the start page contacts no site.
 */
const ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../assets/start-icons/*.{png,jpg}', {
      eager: true,
      query: '?url',
      import: 'default'
    })
  ).map(([path, url]) => [/([^/]+)\.(?:png|jpg)$/.exec(path)?.[1] ?? path, url])
)

interface StartPageProps {
  settings: StartPageSettings
}

interface MenuItem {
  label: string
  disabled?: boolean
  action: () => void
}

interface OpenMenu {
  x: number
  y: number
  items: MenuItem[]
}

/** Stores a new arrangement; the main process checks it before saving. */
function save(next: StartPageSettings): Promise<boolean> {
  return window.teneke.setSetting('startPage', next)
}

function open(url: string): void {
  run('navigate', window.teneke.navigate(url))
}

/**
 * The browser's own new tab page, drawn by the UI over the page area (no
 * website runs here). Pinned sites on top, then the categories.
 */
export function StartPage({ settings }: StartPageProps): React.JSX.Element {
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const closeMenu = useCallback(() => {
    setMenu(null)
  }, [])
  const pinned = pinnedTiles(settings)
  const groups = visibleGroups(settings)
  const hidden = hiddenGroups(settings)

  const change = (next: StartPageSettings): void => {
    run('setSetting', save(next))
  }

  const tileMenu = (tile: Tile): MenuItem[] => {
    const items: MenuItem[] = [
      isPinned(settings, tile.url)
        ? {
            label: 'Sık kullanılanlardan kaldır',
            action: () => {
              change(togglePin(settings, tile.url))
            }
          }
        : {
            label: canPin(settings)
              ? 'Sık kullanılanlara sabitle'
              : `Sık kullanılanlar dolu (en fazla ${String(MAX_PINNED_SITES)})`,
            disabled: !canPin(settings),
            action: () => {
              change(togglePin(settings, tile.url))
            }
          }
    ]
    if (tile.iconId === null) {
      items.push({
        label: 'Siteyi kaldır',
        action: () => {
          change(removeCustomSite(settings, tile.url))
        }
      })
    }
    return items
  }

  const showMenu = (event: React.MouseEvent, items: MenuItem[]): void => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY, items })
  }

  return (
    <main
      aria-label="Başlangıç sayfası"
      className="relative min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-8 text-neutral-200"
    >
      <div className="mx-auto max-w-4xl space-y-8">
        <div className="flex items-center gap-3">
          <img src={logoUrl} alt="" className="h-12 w-12" draggable={false} />
          <span className="text-2xl font-semibold tracking-wide text-neutral-100">Teneke</span>
        </div>
        <section aria-label="Sık kullanılanlar">
          <h1 className="mb-4 text-lg font-semibold text-neutral-100">Sık kullanılanlar</h1>
          {pinned.length === 0 ? (
            <p className="text-sm text-neutral-400">
              Henüz sabitlenmiş site yok. Aşağıdaki bir siteye sağ tıklayıp “Sık kullanılanlara
              sabitle”yi seç.
            </p>
          ) : (
            <ul className="grid grid-cols-4 gap-3 sm:grid-cols-8">
              {pinned.map((tile) => (
                <li key={tile.url}>
                  <TileButton
                    tile={tile}
                    large
                    onContextMenu={(event) => {
                      showMenu(event, tileMenu(tile))
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        {groups.map((group) => (
          <section key={group.id} aria-label={group.name}>
            <h2>
              <button
                type="button"
                aria-expanded={!group.collapsed}
                title="Sağ tık: kategoriyi gizle"
                onClick={() => {
                  change(toggleCollapsed(settings, group.id))
                }}
                onContextMenu={(event) => {
                  showMenu(event, [
                    {
                      label: 'Kategoriyi gizle',
                      action: () => {
                        change(toggleHidden(settings, group.id))
                      }
                    }
                  ])
                }}
                className="flex items-center gap-2 rounded-md px-1 text-sm font-semibold tracking-wide text-neutral-300 uppercase hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <span aria-hidden className="inline-block w-3">
                  {group.collapsed ? '▸' : '▾'}
                </span>
                {group.name}
              </button>
            </h2>
            {!group.collapsed && (
              <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {group.tiles.map((tile) => (
                  <li key={tile.url}>
                    <TileButton
                      tile={tile}
                      onContextMenu={(event) => {
                        showMenu(event, tileMenu(tile))
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <AddSiteForm settings={settings} />

        {hidden.length > 0 && (
          <section aria-label="Gizlenen kategoriler" className="text-sm text-neutral-400">
            <span className="mr-2">Gizlenen kategoriler:</span>
            {hidden.map((group) => (
              <button
                key={group.id}
                type="button"
                title="Geri getir"
                onClick={() => {
                  change(toggleHidden(settings, group.id))
                }}
                className="mr-2 mb-1 rounded-full bg-neutral-800 px-3 py-1 text-neutral-200 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                {group.name} ＋
              </button>
            ))}
          </section>
        )}
      </div>

      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
    </main>
  )
}

function TileButton({
  tile,
  large = false,
  onContextMenu
}: {
  tile: Tile
  large?: boolean
  onContextMenu: (event: React.MouseEvent) => void
}): React.JSX.Element {
  const icon = tile.iconId === null ? undefined : ICONS[tile.iconId]
  const box = large ? 'size-12' : 'size-8'
  return (
    <button
      type="button"
      title={tile.url}
      onClick={() => {
        open(tile.url)
      }}
      onContextMenu={onContextMenu}
      className={`flex w-full flex-col items-center gap-2 rounded-xl p-2 text-center hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500 ${large ? 'py-3' : ''}`}
    >
      <span
        className={`flex ${box} items-center justify-center overflow-hidden rounded-lg ${icon ? 'bg-white' : 'bg-sky-700 text-lg font-semibold text-white'}`}
      >
        {icon ? (
          <img src={icon} alt="" className="size-full object-contain p-1" draggable={false} />
        ) : (
          tileLetter(tile.name)
        )}
      </span>
      <span className="w-full truncate text-xs text-neutral-200">{tile.name}</span>
    </button>
  )
}

function ContextMenu({
  menu,
  onClose
}: {
  menu: OpenMenu
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const close = (event: MouseEvent): void => {
      if (!ref.current?.contains(event.target as Node)) onClose()
    }
    // On the document: the menu may have no focusable item (all disabled).
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      role="menu"
      // Kept inside the window near its right / bottom edge.
      style={{
        left: Math.min(menu.x, window.innerWidth - 260),
        top: Math.min(menu.y, window.innerHeight - 40 * menu.items.length - 16)
      }}
      className="fixed z-10 min-w-56 rounded-lg bg-neutral-800 py-1 text-sm shadow-xl ring-1 ring-neutral-700"
    >
      {menu.items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            onClose()
            item.action()
          }}
          className="block w-full px-4 py-1.5 text-left text-neutral-100 hover:bg-neutral-700 focus-visible:bg-neutral-700 focus-visible:outline-none disabled:text-neutral-500 disabled:hover:bg-transparent"
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

/** "Kendi siteni ekle": a name and an address ("example.com" is enough). */
function AddSiteForm({ settings }: { settings: StartPageSettings }): React.JSX.Element {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  return (
    <section aria-label="Kendi siteni ekle">
      <h2 className="mb-3 text-sm font-semibold tracking-wide text-neutral-300 uppercase">
        Kendi siteni ekle
      </h2>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const result = addCustomSite(settings, name, address)
          if (!result.ok) {
            setMessage({ ok: false, text: result.message })
            return
          }
          save(result.settings).then(
            (accepted) => {
              if (accepted) {
                setName('')
                setAddress('')
                setMessage({ ok: true, text: 'Eklendi.' })
              } else {
                setMessage({
                  ok: false,
                  text: 'Eklenemedi: adres geçerli değil ya da bu site zaten ekli. Örnek: example.com'
                })
              }
            },
            (error: unknown) => {
              console.error('[start page] Adding a site failed:', error)
              setMessage({ ok: false, text: 'Eklenemedi.' })
            }
          )
        }}
      >
        <input
          type="text"
          aria-label="Site adı"
          placeholder="Ad"
          maxLength={MAX_SITE_NAME_LENGTH}
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setMessage(null)
          }}
          className="w-40 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:outline-2 focus:outline-sky-500"
        />
        <input
          type="text"
          aria-label="Site adresi"
          placeholder="Adres (ör. example.com)"
          spellCheck={false}
          maxLength={2048}
          value={address}
          onChange={(event) => {
            setAddress(event.target.value)
            setMessage(null)
          }}
          className="min-w-0 flex-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:outline-2 focus:outline-sky-500"
        />
        <button
          type="submit"
          className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          Ekle
        </button>
        {message && (
          <p
            role="status"
            className={`w-full text-sm ${message.ok ? 'text-green-400' : 'text-red-300'}`}
          >
            {message.text}
          </p>
        )}
      </form>
    </section>
  )
}
