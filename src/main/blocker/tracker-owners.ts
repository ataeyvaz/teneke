/**
 * Privacy dashboard: which company a blocked address belongs to. Our own,
 * hand-made list of common ad and tracking domains (owner decision
 * 2026-11-16: no third-party tracker database, so no new package and no
 * licence question). An address not in the list is shown by its own name.
 *
 * A domain covers its subdomains ("stats.g.doubleclick.net" -> Google).
 */
import { loginSite } from '../fire/login-watch'
import { siteKey } from './AdBlocker'

const OWNERS: Readonly<Record<string, readonly string[]>> = {
  Google: [
    'doubleclick.net',
    'google-analytics.com',
    'googletagmanager.com',
    'googletagservices.com',
    'googlesyndication.com',
    'googleadservices.com',
    'googleads.g.doubleclick.net',
    'adservice.google.com',
    'pagead2.googlesyndication.com',
    'googleoptimize.com',
    'app-measurement.com',
    'firebaselogging.googleapis.com',
    'admob.com',
    '2mdn.net',
    'gstatic.com',
    'googleapis.com',
    'google.com',
    'youtube.com',
    'ytimg.com'
  ],
  Meta: [
    'facebook.net',
    'facebook.com',
    'fbcdn.net',
    'fbsbx.com',
    'instagram.com',
    'cdninstagram.com',
    'whatsapp.net'
  ],
  Microsoft: [
    'bing.com',
    'clarity.ms',
    'msn.com',
    'live.com',
    'microsoft.com',
    'linkedin.com',
    'licdn.com',
    'ads.linkedin.com',
    'adnxs.com',
    'adnxs-simple.com',
    'xandr.com',
    'azureedge.net'
  ],
  Amazon: [
    'amazon-adsystem.com',
    'assoc-amazon.com',
    'media-amazon.com',
    'amazon.com',
    'aax.amazon-adsystem.com'
  ],
  'TikTok (ByteDance)': ['tiktok.com', 'tiktokcdn.com', 'byteoversea.com', 'ibytedtos.com'],
  'X (Twitter)': ['twitter.com', 'x.com', 'twimg.com', 'ads-twitter.com', 't.co'],
  Yandex: [
    'yandex.ru',
    'yandex.com',
    'yandex.com.tr',
    'yandex.net',
    'yastatic.net',
    'mc.yandex.ru'
  ],
  Criteo: ['criteo.com', 'criteo.net'],
  Taboola: ['taboola.com', 'taboolasyndication.com'],
  Outbrain: ['outbrain.com', 'outbrainimg.com'],
  Adobe: ['demdex.net', 'omtrdc.net', '2o7.net', 'everesttech.net', 'adobedtm.com', 'typekit.net'],
  Oracle: ['bluekai.com', 'addthis.com', 'moatads.com', 'moat.com'],
  'The Trade Desk': ['adsrvr.org'],
  PubMatic: ['pubmatic.com'],
  Magnite: ['rubiconproject.com', 'magnite.com'],
  'Index Exchange': ['casalemedia.com', 'indexww.com'],
  OpenX: ['openx.net', 'openx.com'],
  Quantcast: ['quantserve.com', 'quantcount.com', 'quantcast.com'],
  comScore: ['scorecardresearch.com', 'comscore.com'],
  Nielsen: ['imrworldwide.com', 'exelator.com'],
  Hotjar: ['hotjar.com', 'hotjar.io'],
  Mixpanel: ['mixpanel.com', 'mxpnl.com'],
  Segment: ['segment.com', 'segment.io'],
  Amplitude: ['amplitude.com'],
  HubSpot: [
    'hubspot.com',
    'hs-analytics.net',
    'hs-scripts.com',
    'hsforms.com',
    'hscollectedforms.net',
    'hs-banner.com',
    'usemessages.com'
  ],
  Salesforce: ['krxd.net', 'exacttarget.com', 'pardot.com', 'evergage.com'],
  Snap: ['snapchat.com', 'sc-static.net'],
  Pinterest: ['pinterest.com', 'pinimg.com'],
  Reddit: ['reddit.com', 'redditstatic.com', 'redditmedia.com'],
  Yahoo: ['yahoo.com', 'yimg.com', 'adtech.com', 'advertising.com'],
  'New Relic': ['newrelic.com', 'nr-data.net'],
  Sentry: ['sentry.io', 'sentry-cdn.com'],
  Cloudflare: ['cloudflareinsights.com'],
  Optimizely: ['optimizely.com'],
  OneTrust: ['onetrust.com', 'cookielaw.org'],
  Cookiebot: ['cookiebot.com'],
  Braze: ['braze.com', 'appboycdn.com'],
  Branch: ['branch.io', 'app.link'],
  AppsFlyer: ['appsflyer.com'],
  Adjust: ['adjust.com'],
  Smartadserver: ['smartadserver.com'],
  Sovrn: ['lijit.com', 'sovrn.com'],
  Teads: ['teads.tv'],
  'Media.net': ['media.net'],
  Lotame: ['crwdcntrl.net'],
  LiveRamp: ['rlcdn.com', 'pippio.com'],
  ID5: ['id5-sync.com'],
  Tapad: ['tapad.com'],
  Sharethrough: ['sharethrough.com'],
  TripleLift: ['3lift.com'],
  Yieldmo: ['yieldmo.com'],
  GumGum: ['gumgum.com'],
  Matomo: ['matomo.cloud'],
  Vungle: ['vungle.com'],
  Unity: ['unityads.unity3d.com'],
  AppLovin: ['applovin.com', 'applvn.com'],
  Mgid: ['mgid.com'],
  Insider: ['useinsider.com']
}

const BY_DOMAIN: ReadonlyMap<string, string> = new Map(
  Object.entries(OWNERS).flatMap(([owner, domains]) =>
    domains.map((domain) => [domain, owner] as const)
  )
)

/** The known company of `hostname` (itself or a parent domain), else null. */
export function companyOf(hostname: string): string | null {
  // "Example.COM." is the same name as "example.com".
  let host = siteKey(hostname).replace(/\.+$/, '')
  for (;;) {
    const owner = BY_DOMAIN.get(host)
    if (owner !== undefined) return owner
    const dot = host.indexOf('.')
    if (dot < 0) return null
    host = host.slice(dot + 1)
  }
}

/**
 * What the dashboard lists for a blocked address: its company, or else its
 * site name ("cdn.tracker.example" -> "tracker.example"). null for an
 * address that has no host name.
 */
export function trackerOwner(url: string): string | null {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return null
  }
  if (hostname === '') return null
  return companyOf(hostname) ?? loginSite(hostname) ?? siteKey(hostname)
}

/** Every company named in the list (for tests). */
export function knownCompanies(): string[] {
  return [...new Set(BY_DOMAIN.values())]
}
