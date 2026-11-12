import { DUAL_SEARCH_TEMPLATES } from '@shared/constants'

export interface DualSearchTemplates {
  left: string
  right: string
}

/** Environment variable that points dual search at local fake engines (e2e tests only). */
export const DUAL_SEARCH_TEST_ENV = 'TENEKE_E2E_DUAL_SEARCH'

function isSearchTemplate(value: unknown): value is string {
  if (typeof value !== 'string' || !value.includes('%s')) return false
  try {
    const protocol = new URL(value.replace('%s', 'x')).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * The two search engines of dual search. End-to-end tests run offline and
 * replace them with pages of the local test site through an environment
 * variable, which is ignored in packaged (installed) builds.
 */
export function resolveDualSearchTemplates(
  isPackaged: boolean,
  env: Record<string, string | undefined>
): DualSearchTemplates {
  const defaults = { left: DUAL_SEARCH_TEMPLATES.left, right: DUAL_SEARCH_TEMPLATES.right }
  const raw = env[DUAL_SEARCH_TEST_ENV]
  if (isPackaged || raw === undefined) return defaults
  try {
    const parsed = JSON.parse(raw) as { left?: unknown; right?: unknown }
    if (isSearchTemplate(parsed.left) && isSearchTemplate(parsed.right)) {
      return { left: parsed.left, right: parsed.right }
    }
  } catch {
    // Fall through: a malformed value never changes the engines.
  }
  console.warn(`[dual-search] Ignoring invalid ${DUAL_SEARCH_TEST_ENV}`)
  return defaults
}
