import { useEffect, useRef, useState } from 'react'
import { MAX_FIND_TEXT_LENGTH, type FindResult } from '@shared/page-tools'
import { run } from '../lib/ipc'

interface FindBarProps {
  result: FindResult | null
  /** Changes whenever Ctrl+F asks for the find box again (focus + select). */
  focusToken: number
  onClose: () => void
}

/** Searching waits this long after the last key press. */
const FIND_DELAY_MS = 100

/**
 * "Sayfada bul" (Ctrl+F): a strip right above the page. Typing searches the
 * active tab; Enter / Shift+Enter go to the next / previous match; Esc closes
 * (the last match stays selected).
 */
export function FindBar({ result, focusToken, onClose }: FindBarProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusToken])

  // A new text starts a new search (an empty one clears the highlights).
  useEffect(() => {
    const timer = setTimeout(() => {
      run('findInPage', window.teneke.findInPage(text, true, false))
    }, FIND_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [text])

  const step = (forward: boolean): void => {
    if (text !== '') run('findInPage', window.teneke.findInPage(text, forward, true))
  }

  const status =
    text === '' || result === null
      ? ''
      : result.matches === 0
        ? 'Bulunamadı'
        : `${String(result.active)}/${String(result.matches)}`

  return (
    <div
      role="search"
      aria-label="Sayfada bul"
      className="flex h-10 items-center gap-2 border-b border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100"
    >
      <input
        ref={inputRef}
        type="text"
        value={text}
        maxLength={MAX_FIND_TEXT_LENGTH}
        placeholder="Sayfada bul"
        aria-label="Sayfada aranacak metin"
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            step(!event.shiftKey)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
        className="h-7 w-72 max-w-[50%] rounded-md bg-neutral-800 px-2 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500"
      />
      <span
        role="status"
        aria-label="Bulunan"
        className={`min-w-16 tabular-nums ${result?.matches === 0 && text !== '' ? 'text-amber-300' : 'text-neutral-400'}`}
      >
        {status}
      </span>
      <BarButton
        label="Önceki (Shift+Enter)"
        onClick={() => {
          step(false)
        }}
      >
        ↑
      </BarButton>
      <BarButton
        label="Sonraki (Enter)"
        onClick={() => {
          step(true)
        }}
      >
        ↓
      </BarButton>
      <span className="flex-1" />
      <BarButton label="Kapat (Esc)" onClick={onClose}>
        ✕
      </BarButton>
    </div>
  )
}

function BarButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="rounded-md px-2 py-0.5 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
    >
      {children}
    </button>
  )
}
