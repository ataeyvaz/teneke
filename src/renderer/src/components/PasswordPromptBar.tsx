import { useEffect, useState } from 'react'
import type { PasswordPrompt, SaveAnswer } from '@shared/passwords'
import { run } from '../lib/ipc'

/** Seconds to wait, in words ("12 sn"). */
export function waitText(ms: number): string {
  return `${String(Math.ceil(ms / 1000))} sn`
}

const pill =
  'flex h-8 shrink-0 items-center gap-1 rounded-full bg-sky-500/15 pr-1 pl-3 text-sm whitespace-nowrap text-sky-100'
const primary =
  'rounded-full bg-sky-600 px-2.5 py-0.5 text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-50'
const plain =
  'rounded-full px-2.5 py-0.5 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500'

/**
 * The password bar in the toolbar: "save the password?", the master password
 * when the vault is locked, or which account to fill. Main remembers the page
 * it is about; only the answer goes back.
 */
export function PasswordPromptBar(): React.JSX.Element | null {
  const [prompt, setPrompt] = useState<PasswordPrompt | null>(null)
  const [master, setMaster] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(
    () =>
      window.teneke.onPasswordPrompt((next) => {
        setPrompt(next)
        setMaster('')
        setMessage(null)
      }),
    []
  )
  if (prompt === null) return null

  const close = (): void => {
    setPrompt(null)
    run('passwordDismiss', window.teneke.passwordDismiss())
  }
  const closeButton = (
    <button
      type="button"
      aria-label="Şifre çubuğunu kapat"
      title="Şimdilik kapat"
      onClick={close}
      className="rounded-full px-1.5 text-neutral-400 hover:bg-neutral-700"
    >
      ✕
    </button>
  )

  if (prompt.kind === 'save') {
    const answer = (value: SaveAnswer): void => {
      setPrompt(null)
      run('passwordSaveAnswer', window.teneke.passwordSaveAnswer(value))
    }
    const who = prompt.username === '' ? '' : ` (${prompt.username})`
    return (
      <div role="group" aria-label="Şifre kaydetme önerisi" className={pill}>
        <span>
          🔑 {prompt.site}
          {who} şifresi {prompt.update ? 'güncellensin mi?' : 'kaydedilsin mi?'}
        </span>
        <button
          type="button"
          className={primary}
          onClick={() => {
            answer('save')
          }}
        >
          {prompt.update ? 'Güncelle' : 'Kaydet'}
        </button>
        <button
          type="button"
          className={plain}
          title="Bu sitede bir daha sorma"
          onClick={() => {
            answer('never')
          }}
        >
          Asla
        </button>
        <button
          type="button"
          aria-label="Şifre çubuğunu kapat"
          title="Şimdilik kapat"
          onClick={() => {
            answer('dismiss')
          }}
          className="rounded-full px-1.5 text-neutral-400 hover:bg-neutral-700"
        >
          ✕
        </button>
      </div>
    )
  }

  if (prompt.kind === 'choose') {
    return (
      <div role="group" aria-label="Hangi hesap doldurulsun" className={pill}>
        <span>🔑 Hangi hesap?</span>
        {prompt.accounts.map((account) => (
          <button
            key={account.id}
            type="button"
            className={plain}
            onClick={() => {
              setPrompt(null)
              run('passwordChoose', window.teneke.passwordChoose(account.id))
            }}
          >
            {account.username === '' ? '(adsız)' : account.username}
          </button>
        ))}
        {closeButton}
      </div>
    )
  }

  return (
    <form
      role="group"
      aria-label="Kayıtlı şifreyi doldur"
      className={pill}
      onSubmit={(event) => {
        event.preventDefault()
        if (master === '' || busy) return
        setBusy(true)
        window.teneke
          .passwordUnlockPage(master)
          .then((result) => {
            if (!result.ok) {
              setMaster('')
              setMessage(
                result.retryInMs > 0
                  ? `Yanlış. ${waitText(result.retryInMs)} bekle`
                  : 'Yanlış şifre'
              )
            }
          })
          .catch((error: unknown) => {
            console.error('[ui] Unlock failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <span title={`${prompt.site} için kayıtlı şifren var`}>🔑 Kayıtlı şifre:</span>
      <input
        type="password"
        aria-label="Ana şifre"
        placeholder="Ana şifre"
        autoComplete="off"
        value={master}
        onChange={(event) => {
          setMaster(event.target.value)
          setMessage(null)
        }}
        className="w-36 rounded-full bg-neutral-900 px-2 py-0.5 text-neutral-100 placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500"
      />
      <button type="submit" className={primary} disabled={busy || master === ''}>
        {busy ? 'Açılıyor…' : 'Aç'}
      </button>
      {message !== null && (
        <span role="alert" className="text-xs text-red-300">
          {message}
        </span>
      )}
      {closeButton}
    </form>
  )
}
