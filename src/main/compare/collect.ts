import type { Session, WebContents } from 'electron'
import type { CompareReport, EngineId } from '@shared/compare'
import { BROWSER_WORLD_ID } from '../app/isolated-world'
import {
  buildCompareReport,
  buildEngineReport,
  parseExtraction,
  queryOf,
  type EngineInput
} from './compare'
import { DUCKDUCKGO_EXTRACT, extractionScript, GOOGLE_EXTRACT, type ExtractConfig } from './extract'

/** Reading a page must never hang the report. */
const READ_TIMEOUT_MS = 5_000

export interface EnginePane {
  contents: WebContents
  /** Search template of the engine shown in this pane (dual search config). */
  template: string
}

function sameOrigin(url: string, template: string): boolean {
  try {
    return new URL(url).origin === new URL(template.replace('%s', 'x')).origin
  } catch {
    return false
  }
}

async function readPane(contents: WebContents, config: ExtractConfig): Promise<unknown> {
  if (contents.isDestroyed()) return null
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null)
    }, READ_TIMEOUT_MS)
  })
  try {
    const read = contents.executeJavaScriptInIsolatedWorld(BROWSER_WORLD_ID, [
      { code: extractionScript(config) }
    ]) as Promise<unknown>
    return await Promise.race([read, timeout])
  } catch (error) {
    console.warn('[compare] Could not read result page:', error)
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function engineInput(
  engine: EngineId,
  name: string,
  pane: EnginePane,
  config: ExtractConfig,
  cookieDomains: readonly string[]
): Promise<EngineInput> {
  const pageUrl = pane.contents.isDestroyed() ? '' : pane.contents.getURL()
  const isSearchPage = sameOrigin(pageUrl, pane.template)
  const raw = isSearchPage ? await readPane(pane.contents, config) : null
  const extraction = parseExtraction(raw)
  if (raw !== null && extraction === null) {
    console.warn(`[compare] ${name} page returned data in an unexpected shape`)
  }
  return { engine, name, pageUrl, isSearchPage, extraction, cookieDomains }
}

/**
 * Builds the comparison report from the two dual search panes, only when the
 * user asks for it. Reads the pages (in an isolated world), the browser's own
 * record of what each page loaded (Resource Timing) and the cookie jar of the
 * web content session. Nothing is stored or sent anywhere.
 */
export async function collectCompareReport(
  left: EnginePane,
  right: EnginePane,
  contentSession: Session
): Promise<CompareReport> {
  const cookieDomains = (await contentSession.cookies.get({})).map((cookie) => cookie.domain ?? '')
  const [leftInput, rightInput] = await Promise.all([
    engineInput('left', 'DuckDuckGo', left, DUCKDUCKGO_EXTRACT, cookieDomains),
    engineInput('right', 'Google', right, GOOGLE_EXTRACT, cookieDomains)
  ])
  return buildCompareReport(
    queryOf(leftInput.pageUrl) || queryOf(rightInput.pageUrl),
    buildEngineReport(leftInput),
    buildEngineReport(rightInput),
    new Date()
  )
}
