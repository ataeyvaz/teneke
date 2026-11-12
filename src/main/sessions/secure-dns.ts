import { SECURE_DNS_PROVIDERS, type SecureDnsChoice } from '@shared/settings'

/**
 * Encrypted DNS (DNS-over-HTTPS) from the settings, as options for Electron's
 * app.configureHostResolver (app-wide: every session uses it).
 *
 * A chosen provider means "secure" mode: names are only ever looked up
 * through that provider, never in plain text; if it cannot be reached, sites
 * do not open (verified on Windows: a fake provider makes lookups fail).
 */

export interface HostResolverOptions {
  secureDnsMode: 'off' | 'automatic' | 'secure'
  secureDnsServers?: string[]
}

/** Environment variable that points "secure" mode at a local fake provider (e2e only). */
export const SECURE_DNS_TEST_ENV = 'TENEKE_E2E_DOH_TEMPLATE'

export function hostResolverOptions(
  choice: SecureDnsChoice,
  testTemplate: string | null = null
): HostResolverOptions {
  if (choice === 'automatic' || choice === 'off') return { secureDnsMode: choice }
  const provider = SECURE_DNS_PROVIDERS.find((p) => p.id === choice)
  // The schema only lets known ids through; unknown → Chromium's default.
  if (!provider) return { secureDnsMode: 'automatic' }
  return { secureDnsMode: 'secure', secureDnsServers: [testTemplate ?? provider.template] }
}

/** The e2e test provider, honoured only in unpackaged (development / test) runs. */
export function secureDnsTestTemplate(
  isPackaged: boolean,
  env: Record<string, string | undefined>
): string | null {
  const raw = env[SECURE_DNS_TEST_ENV]
  if (isPackaged || raw === undefined) return null
  try {
    return new URL(raw).protocol === 'https:' ? raw : null
  } catch {
    return null
  }
}
