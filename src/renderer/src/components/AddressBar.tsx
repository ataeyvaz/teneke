import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { addressCommand, commandAddressLabel, type NamedSite } from '@shared/address-commands'
import { MAX_ADDRESS_INPUT_LENGTH } from '@shared/ipc'
import type { Suggestion } from '@shared/history'
import { hostLabel } from '../lib/history'
import { completeWithCom } from '../lib/address'
import { addressBarLabel, securityOf } from '../lib/display'
import { run } from '../lib/ipc'

interface AddressBarProps {
  url: string
  /** Changes whenever the main process asks to focus the address bar. */
  focusToken: number
  /**
   * Commands ("gmail adresine git", "kuş ara") are understood: the sites the
   * user added to the start page; null when the setting is off.
   */
  commandSites: readonly NamedSite[] | null
  /** The address bar is at the bottom: the suggestion list opens upward. */
  listOpensUp: boolean
  /** The suggestion list opened (true) or closed: it must cover the page. */
  onListChange: (open: boolean) => void
  /** The page has a bookmark (yellow star); null when no star is shown (not a website). */
  bookmarked: boolean | null
}

/** Suggestions are asked for this long after the last key press. */
const SUGGEST_DELAY_MS = 120

/**
 * Shows the site (e.g. "example.com") while idle; shows the full URL and lets
 * the user type while focused. Never shows the page title: a page can choose
 * any title and pretend to be another site. Enter sends the text to the main
 * process, which decides whether it is a URL or a search (the UI never builds
 * URLs itself).
 *
 * Like Chrome: focusing (click, Ctrl+L) selects the whole address, so typing
 * replaces it and Ctrl+C copies the full URL; a second click places the caret.
 * Esc first brings back the original address, a second Esc leaves the bar.
 */
export function AddressBar({
  url,
  focusToken,
  commandSites,
  listOpensUp,
  onListChange,
  bookmarked
}: AddressBarProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const editing = draft !== null
  const security = securityOf(url)
  // What Enter will do with a command, shown before it is pressed. Only a
  // preview: the main process decides again from the text itself.
  const command =
    draft !== null && draft !== url && commandSites !== null
      ? addressCommand(draft, commandSites)
      : null
  // Suggestions for what is typed (history and search), and the one the
  // arrow keys picked (-1: none, Enter does what was typed).
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [selected, setSelected] = useState(-1)
  const listOpen = editing && suggestions.length > 0
  useEffect(() => {
    onListChange(listOpen)
  }, [listOpen, onListChange])
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      if (draft === null || draft.trim() === '' || draft === url) {
        setSuggestions([])
        return
      }
      window.teneke
        .suggest(draft)
        .then((list) => {
          if (!current) return
          setSuggestions(list)
          setSelected(-1)
        })
        .catch((error: unknown) => {
          console.error('[ui] suggest failed:', error)
        })
    }, SUGGEST_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [draft, url])
  // Select everything once the full URL has replaced the site label.
  const selectOnEdit = useRef(false)
  // The click that focused the bar must not collapse that selection on mouseup.
  const focusingClick = useRef(false)

  useLayoutEffect(() => {
    if (editing && selectOnEdit.current) {
      selectOnEdit.current = false
      inputRef.current?.select()
    }
  }, [editing])

  // Ctrl+L / F6 / Alt+D are handled in the main process (they must also work
  // while a website has the focus); it asks us to focus the address bar.
  useEffect(() => {
    if (focusToken > 0) inputRef.current?.focus()
  }, [focusToken])

  /** Opens a suggestion: a visit by its id (main looks it up), a search as typed text. */
  const choose = (suggestion: Suggestion): void => {
    if (suggestion.kind === 'search') run('navigate', window.teneke.navigate(suggestion.text))
    else if (suggestion.kind === 'bookmark') {
      run('bookmarksOpen', window.teneke.bookmarksOpen(suggestion.id, 'current'))
    } else run('historyOpen', window.teneke.historyOpen(suggestion.id, 'current'))
    setSuggestions([])
    inputRef.current?.blur()
  }

  const submit = (complete = false): void => {
    const typed = (draft ?? '').trim()
    const text = complete ? completeWithCom(typed) : typed
    if (text !== '') run('navigate', window.teneke.navigate(text))
    inputRef.current?.blur()
  }

  return (
    <form
      className="relative flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-neutral-800 px-3 focus-within:outline-2 focus-within:outline-sky-500"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {security === 'secure' && (
        <span title="Bağlantı güvenli (HTTPS)" className="shrink-0 text-emerald-400">
          <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-label="Güvenli">
            <path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-2a2 2 0 0 1 4 0v2h-4V7Z" />
          </svg>
        </span>
      )}
      {security === 'insecure' && (
        <span title="Bağlantı güvenli değil (HTTP)" className="shrink-0 text-xs text-amber-400">
          Güvenli değil
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        spellCheck={false}
        autoComplete="off"
        maxLength={MAX_ADDRESS_INPUT_LENGTH}
        aria-label="Adres çubuğu"
        // Hovering shows the full address while the bar displays the site.
        title={editing || url === '' ? undefined : url}
        placeholder="Ara ya da adres yaz"
        className="min-w-0 flex-1 bg-transparent text-sm text-neutral-100 outline-none placeholder:text-neutral-500"
        value={editing ? draft : addressBarLabel(url)}
        onMouseDown={(event) => {
          focusingClick.current = document.activeElement !== event.currentTarget
        }}
        onMouseUp={(event) => {
          if (!focusingClick.current) return
          focusingClick.current = false
          const input = event.currentTarget
          // A drag on the first click keeps the user's own selection.
          if (input.selectionStart === input.selectionEnd) {
            event.preventDefault()
            input.select()
          }
        }}
        onFocus={() => {
          selectOnEdit.current = true
          setDraft(url)
        }}
        onBlur={() => {
          setDraft(null)
        }}
        onChange={(event) => {
          setDraft(event.target.value)
        }}
        onKeyDown={(event) => {
          // The suggestion list: arrows pick, Enter opens the pick, Esc closes it.
          if (listOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setSelected((index) => {
              const count = suggestions.length
              return ((index + 1 + step + count + 1) % (count + 1)) - 1
            })
            return
          }
          const picked = suggestions[selected]
          if (listOpen && event.key === 'Enter' && !event.ctrlKey && picked) {
            event.preventDefault()
            choose(picked)
            return
          }
          if (listOpen && event.key === 'Escape') {
            event.preventDefault()
            setSuggestions([])
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            if (draft !== null && draft !== url) {
              setDraft(url)
              selectOnEdit.current = false
              // The value changes on the next render; select it right after.
              requestAnimationFrame(() => inputRef.current?.select())
            } else {
              inputRef.current?.blur()
            }
          }
          // Ctrl+Enter: "google" -> www.google.com
          if (event.key === 'Enter' && event.ctrlKey) {
            event.preventDefault()
            submit(true)
          }
        }}
      />
      {command && (
        <span
          role="status"
          aria-label="Komut"
          title="Enter’a basınca yapılacak olan (Ayarlar → Arama’dan kapatılabilir)"
          className="max-w-[45%] shrink-0 truncate rounded-full bg-sky-500/20 px-2 py-0.5 text-xs text-sky-200"
        >
          {command.kind === 'go'
            ? `↵ ${commandAddressLabel(command.address)} açılır`
            : `↵ Aranır: ${command.query}`}
        </span>
      )}
      {bookmarked !== null && !editing && (
        <button
          type="button"
          aria-label={bookmarked ? 'Yer iminden çıkar' : 'Yer imi ekle'}
          aria-pressed={bookmarked}
          title={bookmarked ? 'Yer iminden çıkar (Ctrl+D)' : 'Yer imi ekle (Ctrl+D)'}
          onClick={() => {
            run('bookmarksToggle', window.teneke.bookmarksToggle())
          }}
          className={`-mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 ${
            bookmarked ? 'text-amber-400' : 'text-neutral-400'
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill={bookmarked ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9Z" />
          </svg>
        </button>
      )}
      {listOpen && (
        <ul
          role="listbox"
          aria-label="Öneriler"
          className={`absolute inset-x-0 z-30 overflow-hidden rounded-xl bg-neutral-800 py-1 text-sm shadow-2xl ring-1 ring-neutral-700 ${
            listOpensUp ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          {suggestions.map((suggestion, index) => (
            <li
              key={
                suggestion.kind === 'search' ? `s:${suggestion.text}` : `h:${String(suggestion.id)}`
              }
              role="option"
              aria-selected={index === selected}
              // mousedown, not click: the input keeps the focus (no blur first).
              onMouseDown={(event) => {
                event.preventDefault()
                choose(suggestion)
              }}
              onMouseEnter={() => {
                setSelected(index)
              }}
              className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 ${
                index === selected ? 'bg-sky-600/40' : 'hover:bg-neutral-700'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                className="size-4 shrink-0 text-neutral-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                {suggestion.kind === 'search' ? (
                  <>
                    <circle cx="11" cy="11" r="6" />
                    <path d="m20 20-4.5-4.5" />
                  </>
                ) : suggestion.kind === 'bookmark' ? (
                  <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9Z" />
                ) : (
                  <>
                    <circle cx="12" cy="12" r="8" />
                    <path d="M12 8v4l3 2" />
                  </>
                )}
              </svg>
              {suggestion.kind === 'search' ? (
                <span className="truncate text-neutral-100">{suggestion.text}</span>
              ) : (
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-neutral-100">
                    {suggestion.title === '' ? hostLabel(suggestion.url) : suggestion.title}
                  </span>
                  <span className="shrink-0 truncate text-xs text-sky-300">
                    {hostLabel(suggestion.url)}
                  </span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
