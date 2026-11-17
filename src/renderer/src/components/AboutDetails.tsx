import { useEffect, useState } from 'react'
import { AUTHOR_EMAIL, AUTHOR_NAME, LICENSE_NAME, PROJECT_URL, type AboutInfo } from '@shared/about'
import { run } from '../lib/ipc'

/**
 * Which Teneke this is, who makes it and what it is built on: shown in
 * Settings → "Hakkında" and in Help → "Hakkında".
 */
export function AboutDetails(): React.JSX.Element {
  const [about, setAbout] = useState<AboutInfo | null>(null)
  const [update, setUpdate] = useState<string | null>(null)
  useEffect(() => {
    run('getAbout', window.teneke.getAbout().then(setAbout))
    run('getUpdate', window.teneke.getUpdate().then(setUpdate))
  }, [])
  const rows: [string, string][] = about
    ? [
        ['Teneke sürümü', about.packaged ? about.version : `${about.version} (geliştirme)`],
        ['Geliştiren', AUTHOR_NAME],
        ['E-posta', AUTHOR_EMAIL],
        ['Chromium', about.chromium],
        ['Electron', about.electron],
        ['Lisans', `${LICENSE_NAME} (açık kaynak)`]
      ]
    : []
  return (
    <div>
      <dl
        aria-label="Teneke hakkında"
        className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm"
      >
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-neutral-400">{label}</dt>
            <dd className="text-neutral-100">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-neutral-400">
        {update !== null
          ? `Yeni sürüm (${update}) indirildi; araç çubuğundaki “Güncelleme hazır” ile ya da tarayıcıyı kapatınca kurulur.`
          : about?.packaged === false
            ? 'Geliştirme sürümünde otomatik güncelleme kapalı.'
            : 'Güncellemeler kendiliğinden denetlenir (açılıştan kısa süre sonra ve 4 saatte bir).'}
      </p>
      <p className="mt-3 text-sm text-neutral-400">
        Kaynak kod ve sürümler: <span className="text-neutral-200">{PROJECT_URL}</span>
      </p>
    </div>
  )
}
