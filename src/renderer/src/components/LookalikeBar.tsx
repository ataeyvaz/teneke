import { useEffect, useState } from 'react'
import type { LookalikeAnswer, LookalikeWarning } from '@shared/lookalike'
import { run } from '../lib/ipc'

/**
 * The look-alike warning in the toolbar: the page's address imitates a site
 * the user trusts. It does not block the page (a false alarm costs one click).
 */
export function LookalikeBar(): React.JSX.Element | null {
  const [warning, setWarning] = useState<LookalikeWarning | null>(null)
  useEffect(() => window.teneke.onLookalikeWarning(setWarning), [])
  if (warning === null) return null
  const answer = (value: LookalikeAnswer): void => {
    setWarning(null)
    run('lookalikeAnswer', window.teneke.lookalikeAnswer(value))
  }
  return (
    <div
      role="alert"
      aria-label="Benzer site uyarısı"
      className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-red-600/90 pr-1 pl-3 text-sm whitespace-nowrap text-white"
    >
      <span
        title={`Bu sayfanın adresi (${warning.site}), güvendiğin ${warning.looksLike} sitesine benziyor ama o değil. Şifre, kart ya da kimlik bilgisi girme.`}
      >
        ⚠ Bu site <strong>{warning.looksLike}</strong> değil!
      </span>
      <button
        type="button"
        aria-label="Bu siteye güveniyorum"
        title={`${warning.site} sitesini tanıyorum; bir daha uyarma`}
        onClick={() => {
          answer('trust')
        }}
        className="rounded-full px-2.5 py-0.5 hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-white"
      >
        Güveniyorum
      </button>
      <button
        type="button"
        aria-label="Uyarıyı kapat"
        title="Şimdilik kapat"
        onClick={() => {
          answer('dismiss')
        }}
        className="rounded-full px-1.5 hover:bg-red-500"
      >
        ✕
      </button>
    </div>
  )
}
