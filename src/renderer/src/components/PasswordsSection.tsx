import { useEffect, useState } from 'react'
import {
  MIN_MASTER_PASSWORD_LENGTH,
  RESET_CONFIRMATION,
  type PasswordEntry,
  type PasswordListResult,
  type VaultState
} from '@shared/passwords'
import { run } from '../lib/ipc'
import { waitText } from './PasswordPromptBar'

const field =
  'w-full rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-100 placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500'
const button =
  'rounded-lg bg-neutral-700 px-3 py-1.5 text-sm text-neutral-100 hover:bg-neutral-600 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50'
const primaryButton =
  'rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-50'

/** Characters as people count them. */
const lengthOf = (text: string): number => [...new Intl.Segmenter().segment(text)].length

/** A rough strength for the master password: 0 weak .. 3 strong. */
export function strengthOf(password: string): 0 | 1 | 2 | 3 {
  const length = lengthOf(password)
  if (length < MIN_MASTER_PASSWORD_LENGTH) return 0
  const kinds = [/[a-zçğıöşü]/, /[A-ZÇĞİÖŞÜ]/, /\d/, /[^\p{L}\d]/u].filter((r) =>
    r.test(password)
  ).length
  if (length >= 20 || (length >= 16 && kinds >= 3)) return 3
  return kinds >= 3 || length >= 16 ? 2 : 1
}

const STRENGTH_TEXT = ['Çok kısa', 'Zayıf', 'İyi', 'Güçlü'] as const

/** New master password + repeat, with the strength; calls onReady(password) when acceptable. */
function NewPasswordFields({
  label,
  onChange
}: {
  label: string
  onChange: (password: string | null) => void
}): React.JSX.Element {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const strength = strengthOf(first)
  const mismatch = second !== '' && first !== second
  const update = (a: string, b: string): void => {
    onChange(strengthOf(a) > 0 && a === b ? a : null)
  }
  return (
    <div className="space-y-2">
      <input
        type="password"
        aria-label={label}
        placeholder={`${label} (en az ${String(MIN_MASTER_PASSWORD_LENGTH)} karakter)`}
        autoComplete="new-password"
        className={field}
        value={first}
        onChange={(event) => {
          setFirst(event.target.value)
          update(event.target.value, second)
        }}
      />
      <input
        type="password"
        aria-label={`${label} (tekrar)`}
        placeholder={`${label} (tekrar)`}
        autoComplete="new-password"
        className={field}
        value={second}
        onChange={(event) => {
          setSecond(event.target.value)
          update(first, event.target.value)
        }}
      />
      {first !== '' && (
        <p className="text-xs text-neutral-400">
          Güç:{' '}
          <span className={strength >= 2 ? 'text-emerald-300' : 'text-amber-300'}>
            {STRENGTH_TEXT[strength]}
          </span>
          {mismatch && <span className="ml-2 text-red-300">İki şifre aynı değil</span>}
        </p>
      )}
    </div>
  )
}

/** The recovery code, shown once. */
function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }): React.JSX.Element {
  const [written, setWritten] = useState(false)
  return (
    <div
      role="alert"
      className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4"
    >
      <p className="text-sm text-amber-100">
        <strong>Kurtarma kodun</strong> — ana şifreni unutursan kasayı yalnız bu açar. Kâğıda yaz ve
        cüzdan gibi güvenli bir yerde sakla. Bir daha gösterilmez; Teneke de bilmez.
      </p>
      <p
        aria-label="Kurtarma kodu"
        className="rounded bg-neutral-900 px-3 py-2 text-center font-mono text-lg tracking-wider text-neutral-100 select-none"
      >
        {code}
      </p>
      <label className="flex items-center gap-2 text-sm text-neutral-200">
        <input
          type="checkbox"
          className="size-4 accent-sky-500"
          checked={written}
          onChange={(event) => {
            setWritten(event.target.checked)
          }}
        />
        Kodu bir yere yazdım
      </label>
      <button type="button" className={primaryButton} disabled={!written} onClick={onDone}>
        Tamam
      </button>
    </div>
  )
}

/** Settings → "Şifreler": the vault and the saved logins list. */
export function PasswordsSection(): React.JSX.Element {
  const [state, setState] = useState<VaultState | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [form, setForm] = useState<'view' | 'change' | 'recover' | 'reset' | null>(null)
  const [list, setList] = useState<Extract<PasswordListResult, { ok: true }> | null>(null)

  useEffect(() => {
    run('vaultState', window.teneke.vaultState().then(setState))
    return window.teneke.onVaultState((next) => {
      setState(next)
      // A locked vault closes the list (main ends its permission too).
      if (next !== 'unlocked') setList(null)
    })
  }, [])
  // Closing the settings ends the list's permission.
  useEffect(
    () => () => {
      run('passwordEndView', window.teneke.passwordEndView())
    },
    []
  )

  if (state === null) return <p className="text-sm text-neutral-400">Yükleniyor…</p>
  if (code !== null) {
    return (
      <RecoveryCode
        code={code}
        onDone={() => {
          setCode(null)
        }}
      />
    )
  }
  if (state === 'none') {
    return (
      <SetupForm
        onCreated={(recoveryCode) => {
          setCode(recoveryCode)
        }}
      />
    )
  }
  if (list !== null) {
    return (
      <SavedList
        list={list}
        onChange={(next) => {
          setList(next.ok ? next : null)
        }}
        onClose={() => {
          setList(null)
          run('passwordEndView', window.teneke.passwordEndView())
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-neutral-200">
          Kasa: {state === 'unlocked' ? 'açık (sayfalar doldurulabilir)' : 'kilitli'}
        </span>
        {state === 'unlocked' && (
          <button
            type="button"
            className={button}
            onClick={() => {
              run('vaultLock', window.teneke.vaultLock())
            }}
          >
            Şimdi kilitle
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['view', 'Kayıtlı şifreleri göster'],
            ['change', 'Ana şifreyi değiştir'],
            ['recover', 'Ana şifremi unuttum'],
            ['reset', 'Kasayı sıfırla']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={form === id}
            className={form === id ? primaryButton : button}
            onClick={() => {
              setForm(form === id ? null : id)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {form === 'view' && (
        <MasterPasswordForm
          action="Listeyi aç"
          hint="Kasa açık olsa da her seferinde sorulur: bilgisayarının başına başkası oturmuş olabilir."
          submit={async (password) => {
            const result = await window.teneke.passwordList(password)
            if (result.ok) {
              setForm(null)
              setList(result)
            }
            return result.ok ? null : result.retryInMs
          }}
        />
      )}
      {form === 'change' && (
        <ChangeForm
          onDone={() => {
            setForm(null)
          }}
        />
      )}
      {form === 'recover' && (
        <RecoverForm
          onRecovered={(next) => {
            setForm(null)
            setCode(next)
          }}
        />
      )}
      {form === 'reset' && (
        <ResetForm
          onDone={() => {
            setForm(null)
          }}
        />
      )}
    </div>
  )
}

/** One master password box; `submit` returns null on success or the wait (ms) after a wrong one. */
function MasterPasswordForm({
  action,
  hint,
  submit
}: {
  action: string
  hint?: string
  submit: (password: string) => Promise<number | null>
}): React.JSX.Element {
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (password === '' || busy) return
        setBusy(true)
        submit(password)
          .then((wait) => {
            setPassword('')
            if (wait !== null) {
              setMessage(wait > 0 ? `Yanlış şifre. ${waitText(wait)} bekle.` : 'Yanlış şifre.')
            }
          })
          .catch((error: unknown) => {
            console.error('[ui] Vault action failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      {hint !== undefined && <p className="text-sm text-neutral-400">{hint}</p>}
      <input
        type="password"
        aria-label="Ana şifre"
        placeholder="Ana şifre"
        autoComplete="off"
        className={field}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
          setMessage(null)
        }}
      />
      <div className="flex items-center gap-3">
        <button type="submit" className={primaryButton} disabled={busy || password === ''}>
          {busy ? 'Bekle…' : action}
        </button>
        {message !== null && (
          <span role="alert" className="text-sm text-red-300">
            {message}
          </span>
        )}
      </div>
    </form>
  )
}

function SetupForm({ onCreated }: { onCreated: (code: string) => void }): React.JSX.Element {
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (password === null || busy) return
        setBusy(true)
        window.teneke
          .vaultSetup(password)
          .then((result) => {
            if (result.ok) onCreated(result.recoveryCode)
          })
          .catch((error: unknown) => {
            console.error('[ui] Vault setup failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <p className="text-sm text-neutral-300">
        Şifrelerin bu bilgisayarda, yalnız senin ana şifrenle açılan bir kasada saklanır. Ana şifre
        hiçbir yere kaydedilmez; unutursan kurulumda vereceğimiz kurtarma kodu gerekir.
      </p>
      <NewPasswordFields label="Ana şifre" onChange={setPassword} />
      <button type="submit" className={primaryButton} disabled={password === null || busy}>
        {busy ? 'Kasa oluşturuluyor…' : 'Kasayı oluştur'}
      </button>
    </form>
  )
}

function ChangeForm({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (current === '' || next === null || busy) return
        setBusy(true)
        window.teneke
          .vaultChangePassword(current, next)
          .then((result) => {
            setCurrent('')
            if (result.ok) onDone()
            else
              setMessage(
                result.reason === 'weak'
                  ? 'Yeni şifre çok kısa.'
                  : result.retryInMs > 0
                    ? `Şu anki şifre yanlış. ${waitText(result.retryInMs)} bekle.`
                    : 'Şu anki şifre yanlış.'
              )
          })
          .catch((error: unknown) => {
            console.error('[ui] Password change failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <input
        type="password"
        aria-label="Şu anki ana şifre"
        placeholder="Şu anki ana şifre"
        autoComplete="off"
        className={field}
        value={current}
        onChange={(event) => {
          setCurrent(event.target.value)
          setMessage(null)
        }}
      />
      <NewPasswordFields label="Yeni ana şifre" onChange={setNext} />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className={primaryButton}
          disabled={busy || current === '' || next === null}
        >
          Değiştir
        </button>
        {message !== null && (
          <span role="alert" className="text-sm text-red-300">
            {message}
          </span>
        )}
      </div>
    </form>
  )
}

function RecoverForm({ onRecovered }: { onRecovered: (code: string) => void }): React.JSX.Element {
  const [code, setCode] = useState('')
  const [next, setNext] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (code === '' || next === null || busy) return
        setBusy(true)
        window.teneke
          .vaultRecover(code, next)
          .then((result) => {
            if (result.ok) onRecovered(result.recoveryCode)
            else
              setMessage(
                result.reason === 'weak'
                  ? 'Yeni şifre çok kısa.'
                  : result.retryInMs > 0
                    ? `Kod yanlış. ${waitText(result.retryInMs)} bekle.`
                    : 'Kod yanlış.'
              )
          })
          .catch((error: unknown) => {
            console.error('[ui] Recovery failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <p className="text-sm text-neutral-400">
        Kurulumda kâğıda yazdığın kodu gir ve yeni bir ana şifre seç. Kullanınca sana yeni bir kod
        verilir; eskisi geçersiz olur.
      </p>
      <input
        aria-label="Kurtarma kodu"
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
        autoComplete="off"
        spellCheck={false}
        className={`${field} font-mono`}
        value={code}
        onChange={(event) => {
          setCode(event.target.value)
          setMessage(null)
        }}
      />
      <NewPasswordFields label="Yeni ana şifre" onChange={setNext} />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className={primaryButton}
          disabled={busy || code === '' || next === null}
        >
          Kasayı aç
        </button>
        {message !== null && (
          <span role="alert" className="text-sm text-red-300">
            {message}
          </span>
        )}
      </div>
    </form>
  )
}

function ResetForm({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [typed, setTyped] = useState('')
  return (
    <form
      className="space-y-2 rounded-lg border border-red-500/40 bg-red-500/10 p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (typed !== RESET_CONFIRMATION) return
        run('vaultReset', window.teneke.vaultReset(typed).then(onDone))
      }}
    >
      <p className="text-sm text-red-100">
        Kasa ve içindeki <strong>bütün şifreler kalıcı olarak silinir</strong>; geri getirilemez.
        Yalnız ana şifreni de kurtarma kodunu da kaybettiysen yap. Onaylamak için{' '}
        <strong>{RESET_CONFIRMATION}</strong> yaz.
      </p>
      <input
        aria-label="Onay"
        autoComplete="off"
        className={field}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value)
        }}
      />
      <button
        type="submit"
        disabled={typed !== RESET_CONFIRMATION}
        className="rounded-lg bg-red-700 px-3 py-1.5 text-sm text-white hover:bg-red-600 disabled:opacity-50"
      >
        Kasayı ve bütün şifreleri sil
      </button>
    </form>
  )
}

function SavedList({
  list,
  onChange,
  onClose
}: {
  list: Extract<PasswordListResult, { ok: true }>
  onChange: (next: PasswordListResult) => void
  onClose: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const needle = query.trim().toLocaleLowerCase('tr')
  const shown = list.entries.filter(
    (entry) =>
      needle === '' ||
      entry.origin.toLocaleLowerCase('tr').includes(needle) ||
      entry.username.toLocaleLowerCase('tr').includes(needle)
  )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Şifrelerde ara"
          placeholder="Site ya da kullanıcı adı ara"
          className={`${field} max-w-xs`}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
        />
        <button
          type="button"
          className={button}
          onClick={() => {
            window.teneke
              .passwordImport()
              .then((outcome) => {
                if (outcome === null) {
                  setNotice('Liste kapandı; yeniden aç.')
                  return
                }
                const { result } = outcome
                if (result.cancelled) return
                onChange(outcome.list)
                setNotice(
                  result.added + result.updated + result.skipped === 0
                    ? 'Bu dosya okunamadı. Google Şifre Yöneticisi’nden “Dışa aktar” ile alınan .csv dosyasını seç.'
                    : `${String(result.added)} eklendi, ${String(result.updated)} güncellendi, ${String(result.skipped)} atlandı. Dosyada şifreler açık yazılı: işin bittiyse o dosyayı sil.`
                )
              })
              .catch((error: unknown) => {
                console.error('[ui] Import failed:', error)
              })
          }}
        >
          Google / Chrome’dan aktar…
        </button>
        <button type="button" className={button} onClick={onClose}>
          Listeyi kapat
        </button>
      </div>
      {notice !== null && (
        <p role="status" className="text-sm text-amber-200">
          {notice}
        </p>
      )}
      {list.entries.length === 0 ? (
        <p className="text-sm text-neutral-400">
          Henüz kayıtlı şifre yok. Bir siteye giriş yaptığında Teneke kaydetmeyi önerir.
        </p>
      ) : (
        <ul aria-label="Kayıtlı şifreler" className="space-y-1">
          {shown.map((entry) => (
            <SavedRow key={entry.id} entry={entry} onChange={onChange} />
          ))}
        </ul>
      )}
      {list.neverSites.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium text-neutral-300">
            Şifresi hiç kaydedilmeyen siteler
          </h3>
          <ul aria-label="Şifresi hiç kaydedilmeyen siteler" className="space-y-1">
            {list.neverSites.map((origin) => (
              <li
                key={origin}
                className="flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-1.5 text-sm"
              >
                <span className="break-all">{origin}</span>
                <button
                  type="button"
                  aria-label={`${origin} için yeniden sor`}
                  title="Bu sitede yeniden sor"
                  className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100"
                  onClick={() => {
                    run(
                      'passwordRemoveNever',
                      window.teneke.passwordRemoveNever(origin).then(onChange)
                    )
                  }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** One saved login: shown hidden; "Göster" asks main for that one password. No copy button. */
function SavedRow({
  entry,
  onChange
}: {
  entry: PasswordEntry
  onChange: (next: PasswordListResult) => void
}): React.JSX.Element {
  const [password, setPassword] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [username, setUsername] = useState(entry.username)
  const [newPassword, setNewPassword] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  return (
    <li className="space-y-2 rounded-lg bg-neutral-800 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 break-all text-neutral-100">
          {entry.origin.replace(/^https:\/\//, '')}
          <span className="ml-2 text-neutral-400">
            {entry.username === '' ? '(adsız)' : entry.username}
          </span>
        </span>
        <span aria-label="Şifre" className="font-mono text-neutral-300 select-none">
          {password ?? '••••••••'}
        </span>
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-neutral-700"
          onClick={() => {
            if (password !== null) {
              setPassword(null)
              return
            }
            run('passwordReveal', window.teneke.passwordReveal(entry.id).then(setPassword))
          }}
        >
          {password === null ? 'Göster' : 'Gizle'}
        </button>
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-neutral-700"
          onClick={() => {
            setEditing(!editing)
          }}
        >
          Düzenle
        </button>
        {confirmDelete ? (
          <button
            type="button"
            className="rounded bg-red-700 px-2 py-0.5 text-white hover:bg-red-600"
            onClick={() => {
              run('passwordRemove', window.teneke.passwordRemove(entry.id).then(onChange))
            }}
          >
            Silinsin mi? Evet
          </button>
        ) : (
          <button
            type="button"
            className="rounded px-2 py-0.5 text-red-300 hover:bg-neutral-700"
            onClick={() => {
              setConfirmDelete(true)
            }}
          >
            Sil
          </button>
        )}
      </div>
      {editing && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const save = async (): Promise<void> => {
              const current =
                newPassword === '' ? await window.teneke.passwordReveal(entry.id) : newPassword
              if (current === null) return
              onChange(await window.teneke.passwordUpdate(entry.id, username, current))
              setEditing(false)
              setPassword(null)
              setNewPassword('')
            }
            run('passwordUpdate', save())
          }}
        >
          <input
            aria-label="Kullanıcı adı"
            className={`${field} max-w-[14rem]`}
            value={username}
            onChange={(event) => {
              setUsername(event.target.value)
            }}
          />
          <input
            type="password"
            aria-label="Yeni şifre"
            placeholder="Yeni şifre (boş: aynı kalır)"
            autoComplete="new-password"
            className={`${field} max-w-[14rem]`}
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value)
            }}
          />
          <button type="submit" className={primaryButton}>
            Kaydet
          </button>
        </form>
      )}
    </li>
  )
}
