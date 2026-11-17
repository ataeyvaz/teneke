import { useState } from 'react'
import { MIN_BACKUP_PASSWORD_LENGTH } from '@shared/backup'
import { waitText } from './PasswordPromptBar'

const field =
  'w-full rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-100 placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500'
const primaryButton =
  'rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-50'

const lengthOf = (text: string): number => [...new Intl.Segmenter().segment(text)].length

/** Settings → "Yedekleme ve taşınma": make a locked backup file, or restore one. */
export function BackupSection(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <CreateBackup />
      <RestoreBackup />
    </div>
  )
}

function CreateBackup(): React.JSX.Element {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [withPasswords, setWithPasswords] = useState(false)
  const [master, setMaster] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const ready =
    lengthOf(password) >= MIN_BACKUP_PASSWORD_LENGTH &&
    password === repeat &&
    (!withPasswords || master !== '')
  return (
    <form
      aria-label="Yedek dosyası oluştur"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || busy) return
        setBusy(true)
        setMessage(null)
        window.teneke
          .backupCreate(password, withPasswords ? master : null)
          .then((result) => {
            setMaster('')
            if (result.ok) {
              setPassword('')
              setRepeat('')
              setMessage({
                ok: true,
                text: `Kaydedildi: ${result.fileName} — ${String(result.bookmarks)} yer imi, ${String(result.readingList)} okuma listesi sayfası${result.passwords === null ? '' : `, ${String(result.passwords)} şifre`} ve ayarlar.`
              })
            } else if (result.reason !== 'cancelled') {
              setMessage({
                ok: false,
                text:
                  result.reason === 'wrong-master'
                    ? result.retryInMs > 0
                      ? `Ana şifre yanlış. ${waitText(result.retryInMs)} bekle.`
                      : 'Ana şifre yanlış.'
                    : result.reason === 'no-vault'
                      ? 'Henüz şifre kasası yok: şifreler olmadan yedek al.'
                      : result.reason === 'weak'
                        ? 'Yedek şifresi çok kısa.'
                        : 'Dosya kaydedilemedi.'
              })
            }
          })
          .catch((error: unknown) => {
            console.error('[ui] Backup failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <h3 className="text-sm font-medium text-neutral-200">Yedek dosyası oluştur</h3>
      <p className="text-sm text-neutral-400">
        Yer imleri, okuma listesi ve ayarlar (istersen şifreler de) tek dosyaya konur ve senin
        seçeceğin bir şifreyle kilitlenir. Bu şifreyi unutursan dosya açılamaz.
      </p>
      <input
        type="password"
        aria-label="Yedek şifresi"
        placeholder={`Yedek şifresi (en az ${String(MIN_BACKUP_PASSWORD_LENGTH)} karakter)`}
        autoComplete="new-password"
        className={field}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
        }}
      />
      <input
        type="password"
        aria-label="Yedek şifresi (tekrar)"
        placeholder="Yedek şifresi (tekrar)"
        autoComplete="new-password"
        className={field}
        value={repeat}
        onChange={(event) => {
          setRepeat(event.target.value)
        }}
      />
      {repeat !== '' && password !== repeat && (
        <p className="text-xs text-red-300">İki şifre aynı değil</p>
      )}
      <label className="flex items-center gap-2 text-sm text-neutral-200">
        <input
          type="checkbox"
          className="size-4 accent-sky-500"
          checked={withPasswords}
          onChange={(event) => {
            setWithPasswords(event.target.checked)
          }}
        />
        Kayıtlı şifreleri de ekle
      </label>
      {withPasswords && (
        <input
          type="password"
          aria-label="Ana şifre"
          placeholder="Şifre kasasının ana şifresi"
          autoComplete="off"
          className={field}
          value={master}
          onChange={(event) => {
            setMaster(event.target.value)
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButton} disabled={!ready || busy}>
          {busy ? 'Hazırlanıyor…' : 'Yedek dosyasını kaydet…'}
        </button>
        {message !== null && (
          <span
            role={message.ok ? 'status' : 'alert'}
            className={`text-sm ${message.ok ? 'text-emerald-300' : 'text-red-300'}`}
          >
            {message.text}
          </span>
        )}
      </div>
    </form>
  )
}

function RestoreBackup(): React.JSX.Element {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  return (
    <form
      aria-label="Yedekten geri yükle"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (password === '' || busy) return
        setBusy(true)
        setMessage(null)
        window.teneke
          .backupRestore(password)
          .then((result) => {
            if (result.ok) {
              setPassword('')
              const skipped =
                result.passwordsSkipped > 0
                  ? ` ${String(result.passwordsSkipped)} şifre eklenemedi: önce “Şifreler” bölümünde kasayı kur ya da aç, sonra yeniden yükle.`
                  : ''
              setMessage({
                ok: true,
                text: `Geri yüklendi: ${String(result.bookmarks)} yer imi, ${String(result.readingList)} okuma listesi sayfası, ${String(result.settings)} ayar${result.passwords === null ? '' : `, ${String(result.passwords)} şifre`}.${skipped}`
              })
            } else if (result.reason !== 'cancelled') {
              setMessage({
                ok: false,
                text:
                  result.reason === 'wrong'
                    ? 'Yedek şifresi yanlış.'
                    : 'Bu dosya bir Teneke yedeği değil ya da bozuk.'
              })
            }
          })
          .catch((error: unknown) => {
            console.error('[ui] Restore failed:', error)
          })
          .finally(() => {
            setBusy(false)
          })
      }}
    >
      <h3 className="text-sm font-medium text-neutral-200">Yedekten geri yükle</h3>
      <p className="text-sm text-neutral-400">
        Başka bir bilgisayardan getirdiğin yedeği ekler; buradaki hiçbir şey silinmez. Şifreler için
        önce “Şifreler” bölümünde kasayı kur ya da aç.
      </p>
      <input
        type="password"
        aria-label="Yedeğin şifresi"
        placeholder="Yedeğin şifresi"
        autoComplete="off"
        className={field}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButton} disabled={password === '' || busy}>
          {busy ? 'Yükleniyor…' : 'Yedek dosyasını seç…'}
        </button>
        {message !== null && (
          <span
            role={message.ok ? 'status' : 'alert'}
            className={`text-sm ${message.ok ? 'text-emerald-300' : 'text-red-300'}`}
          >
            {message.text}
          </span>
        )}
      </div>
    </form>
  )
}
