import type { TabLoadError } from '@shared/ipc'
import { formatDisplayUrl } from '../lib/display'
import { describeLoadError } from '../lib/load-error'
import { run } from '../lib/ipc'

interface ErrorPageProps {
  error: TabLoadError
  /** The tab has a page to go back to (certificate warning: "go back to safety"). */
  canGoBack: boolean
  /** Opens the home page in this tab (when there is nothing to go back to). */
  onHome: () => void
}

/**
 * Shown under the toolbar when a page failed to load. Rendered by the browser
 * UI itself, so websites never get to draw (or spoof) it. Certificate problems
 * get a red security warning; they cannot be bypassed.
 */
export function ErrorPage({ error, canGoBack, onHome }: ErrorPageProps): React.JSX.Element {
  const text = describeLoadError(error.description)
  // The site is on a deceptive / malicious site list: stopped before loading.
  if (error.threat !== null) {
    return <ThreatWarning error={error} canGoBack={canGoBack} onHome={onHome} />
  }
  // An http:// address was upgraded and HTTPS did not work (any reason,
  // including a certificate problem): the user may continue over HTTP.
  if (error.httpsUpgradeFailed) {
    return <NoHttpsWarning error={error} canGoBack={canGoBack} onHome={onHome} />
  }
  if (text.kind === 'certificate') {
    return <CertificateWarning error={error} canGoBack={canGoBack} onHome={onHome} />
  }
  return (
    <main
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-3 bg-neutral-100 p-8 text-center text-neutral-800"
    >
      <h1 className="text-2xl font-semibold">{text.title}</h1>
      <p className="max-w-md text-neutral-600">{text.hint}</p>
      <p className="max-w-md break-all text-sm text-neutral-500">{formatDisplayUrl(error.url)}</p>
      <button
        type="button"
        className="mt-2 rounded-md bg-sky-600 px-4 py-2 text-white hover:bg-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
        onClick={() => {
          run('reload', window.teneke.reload())
        }}
      >
        Tekrar dene
      </button>
      <p className="text-xs text-neutral-400">{error.description}</p>
    </main>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function CertificateWarning({ error, canGoBack, onHome }: ErrorPageProps): React.JSX.Element {
  const text = describeLoadError(error.description)
  return (
    <main
      role="alert"
      aria-label="Güvenlik uyarısı"
      className="flex flex-1 flex-col items-center justify-center overflow-y-auto bg-red-950 p-8 text-red-50"
    >
      <div className="max-w-xl space-y-4">
        <svg
          viewBox="0 0 24 24"
          className="size-14 text-red-400"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
        <h1 className="text-3xl font-semibold">{text.title}</h1>
        <p className="text-lg">
          <strong className="break-all">{hostOf(error.url)}</strong> sitesinin kimliği
          doğrulanamadı.
        </p>
        <p className="text-red-100">{text.reason}</p>
        <p className="text-red-200">{text.hint}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            className="rounded-md bg-white px-4 py-2 font-medium text-red-900 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={() => {
              if (canGoBack) run('back', window.teneke.back())
              else onHome()
            }}
          >
            {canGoBack ? 'Güvenli sayfaya geri dön' : 'Ana sayfaya git'}
          </button>
          <button
            type="button"
            className="rounded-md px-4 py-2 text-red-100 ring-1 ring-red-300/50 hover:bg-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={() => {
              run('reload', window.teneke.reload())
            }}
          >
            Tekrar dene
          </button>
        </div>
        <details className="pt-2 text-sm text-red-200">
          <summary className="cursor-pointer">Ayrıntılar</summary>
          <p className="mt-2 break-all">Adres: {formatDisplayUrl(error.url)}</p>
          <p>Hata kodu: {error.description}</p>
          <p>Bilgisayarının tarihi: {new Date().toLocaleString('tr-TR')}</p>
        </details>
      </div>
    </main>
  )
}

function NoHttpsWarning({ error, canGoBack, onHome }: ErrorPageProps): React.JSX.Element {
  return (
    <main
      role="alert"
      aria-label="Güvensiz bağlantı uyarısı"
      className="flex flex-1 flex-col items-center justify-center overflow-y-auto bg-amber-950 p-8 text-amber-50"
    >
      <div className="max-w-xl space-y-4">
        <h1 className="text-3xl font-semibold">Bu site güvenli bağlantı sunmuyor</h1>
        <p className="text-lg">
          Teneke <strong className="break-all">{hostOf(error.url)}</strong> sitesini şifreli
          bağlantıyla (HTTPS) açmayı denedi, ama site bunu desteklemiyor ya da hata verdi.
        </p>
        <p className="text-amber-100">
          Şifresiz (HTTP) bağlantıda gördüğün ve gönderdiğin her şey, aynı ağdaki başkaları
          tarafından okunabilir ya da değiştirilebilir. Bu sitede şifre ya da kart bilgisi girme.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            className="rounded-md bg-white px-4 py-2 font-medium text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={() => {
              if (canGoBack) run('back', window.teneke.back())
              else onHome()
            }}
          >
            {canGoBack ? 'Geri dön' : 'Ana sayfaya git'}
          </button>
          <button
            type="button"
            className="rounded-md px-4 py-2 text-amber-100 ring-1 ring-amber-300/50 hover:bg-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={() => {
              run('continueOverHttp', window.teneke.continueOverHttp())
            }}
          >
            Güvensiz bağlantıyla devam et (HTTP)
          </button>
        </div>
        <details className="pt-2 text-sm text-amber-200">
          <summary className="cursor-pointer">Ayrıntılar</summary>
          <p className="mt-2">
            Yalnızca HTTPS modu açık (Ayarlar). Devam edersen bu site, tarayıcı kapanana kadar
            şifresiz açılır.
          </p>
          <p>Hata kodu: {error.description}</p>
        </details>
      </div>
    </main>
  )
}

const THREAT_TEXT = {
  phishing: {
    title: 'Sahte site uyarısı',
    lead: 'sitesi kimlik avı (sahte site) olarak biliniyor.',
    body: 'Bu tür siteler tanıdığın bir şirketi ya da bankayı taklit eder ve şifreni, kart bilgilerini ya da kişisel bilgilerini çalmaya çalışır. Bu sitede hiçbir bilgi girme.'
  },
  malware: {
    title: 'Zararlı site uyarısı',
    lead: 'sitesi zararlı yazılım dağıtan bir site olarak biliniyor.',
    body: 'Bu site bilgisayarına virüs ya da başka zararlı programlar bulaştırmaya çalışabilir. Buradan hiçbir şey indirme ve açma.'
  }
} as const

function ThreatWarning({ error, canGoBack, onHome }: ErrorPageProps): React.JSX.Element {
  const text = THREAT_TEXT[error.threat ?? 'phishing']
  return (
    <main
      role="alert"
      aria-label={text.title}
      className="flex flex-1 flex-col items-center justify-center overflow-y-auto bg-red-800 p-8 text-white"
    >
      <div className="max-w-xl space-y-4">
        <svg
          viewBox="0 0 24 24"
          className="size-14 text-white"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
        <h1 className="text-3xl font-semibold">{text.title}</h1>
        <p className="text-lg">
          <strong className="break-all">{hostOf(error.url)}</strong> {text.lead}
        </p>
        <p className="text-red-50">{text.body}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            autoFocus
            className="rounded-md bg-white px-5 py-2.5 font-semibold text-red-900 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={() => {
              if (canGoBack) run('back', window.teneke.back())
              else onHome()
            }}
          >
            Güvenli yere dön
          </button>
        </div>
        <details className="pt-4 text-sm text-red-100">
          <summary className="cursor-pointer">Ayrıntılar</summary>
          <p className="mt-2">
            Teneke bu adresi, bu bilgisayarda tutulan açık sahte ve zararlı site listeleriyle
            karşılaştırdı (Phishing.Database, URLhaus). Adres kimseye gönderilmedi.
          </p>
          <p className="mt-1 break-all">Adres: {formatDisplayUrl(error.url)}</p>
          <p className="mt-3">
            Bu sitenin güvenli olduğundan eminsen (liste yanılmış olabilir):{' '}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
              onClick={() => {
                run('proceedPastThreat', window.teneke.proceedPastThreat())
              }}
            >
              Riski anlıyorum, siteye git
            </button>
          </p>
        </details>
      </div>
    </main>
  )
}
