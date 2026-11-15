import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { addressCommand, commandAddressLabel, type NamedSite } from '@shared/address-commands'
import { MAX_ADDRESS_INPUT_LENGTH } from '@shared/ipc'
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
}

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
export function AddressBar({ url, focusToken, commandSites }: AddressBarProps): React.JSX.Element {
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

  const submit = (complete = false): void => {
    const typed = (draft ?? '').trim()
    const text = complete ? completeWithCom(typed) : typed
    if (text !== '') run('navigate', window.teneke.navigate(text))
    inputRef.current?.blur()
  }

  return (
    <form
      className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-neutral-800 px-3 focus-within:outline-2 focus-within:outline-sky-500"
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
    </form>
  )
}
