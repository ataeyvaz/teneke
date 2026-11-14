import { useEffect, useState } from 'react'
import { SITE_PERMISSION_NAMES, type SitePermissionEntry } from '@shared/permissions'
import { run } from '../lib/ipc'
import { groupBySite } from '../lib/permission-prompt'

/**
 * Settings: every remembered site permission, with "✕" to forget it. The list
 * lives in the main process; this only shows it and names an entry to forget.
 */
export function SitePermissionList(): React.JSX.Element {
  const [entries, setEntries] = useState<SitePermissionEntry[] | null>(null)
  useEffect(() => {
    run('listSitePermissions', window.teneke.listSitePermissions().then(setEntries))
  }, [])

  if (entries === null) return <p className="text-sm text-neutral-400">Yükleniyor…</p>
  if (entries.length === 0) {
    return <p className="text-sm text-neutral-400">Hatırlanan bir site izni yok.</p>
  }
  return (
    <ul aria-label="Site izinleri" className="space-y-2">
      {groupBySite(entries).map((group) => (
        <li key={group.label} className="rounded-lg bg-neutral-800 px-3 py-2 text-sm">
          <div className="font-medium break-all text-neutral-100">{group.label}</div>
          <ul className="mt-1 flex flex-wrap gap-2">
            {group.entries.map((entry) => {
              const name = SITE_PERMISSION_NAMES[entry.kind]
              return (
                <li
                  key={entry.kind}
                  className="flex items-center gap-1 rounded-full bg-neutral-700/60 py-0.5 pr-1 pl-3"
                >
                  <span>
                    {name}:{' '}
                    <span
                      className={entry.decision === 'allow' ? 'text-emerald-300' : 'text-amber-300'}
                    >
                      {entry.decision === 'allow' ? 'izinli' : 'reddedildi'}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`${group.label} için ${name} kararını sil`}
                    title="Kararı sil (site yeniden sorar)"
                    className="rounded-full px-2 text-neutral-400 hover:bg-neutral-600 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                    onClick={() => {
                      run(
                        'removeSitePermission',
                        window.teneke.removeSitePermission(entry.site, entry.kind).then(setEntries)
                      )
                    }}
                  >
                    ✕
                  </button>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ul>
  )
}
