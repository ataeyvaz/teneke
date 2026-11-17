import { Script } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { READER_SCRIPT, READER_WORLD_ID, toggleReader } from '../../src/main/reading/reader-mode'

describe('reader mode', () => {
  it('the script is valid JavaScript with Readability inside', () => {
    // Compiled only, never run.
    expect(() => new Script(READER_SCRIPT)).not.toThrow()
    expect(READER_SCRIPT).toContain('function Readability(')
  })

  it('copies through an allowlist: no scripts, frames, forms or inline styles from the page', () => {
    // Our view (after Readability, which only works on a copy of the document).
    const view = READER_SCRIPT.slice(READER_SCRIPT.indexOf("const HOST_ID = '__teneke_reader'"))
    expect(view).toMatch(/DROPPED = new Set\(\['SCRIPT','STYLE','IFRAME'/)
    expect(view).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|setAttribute\('on/)
    expect(view).toContain("mode: 'closed'")
  })

  it('runs only on web pages and checks the answer', async () => {
    const page = (url: string, answer: unknown) => ({
      isDestroyed: () => false,
      getURL: () => url,
      executeJavaScriptInIsolatedWorld: vi.fn(() => Promise.resolve(answer))
    })
    const web = page('https://a.com/', 'opened')
    expect(await toggleReader(web)).toBe('opened')
    expect(web.executeJavaScriptInIsolatedWorld).toHaveBeenCalledWith(READER_WORLD_ID, [
      { code: READER_SCRIPT }
    ])
    expect(await toggleReader(page('app://ui/', 'opened'))).toBeNull()
    expect(await toggleReader(page('https://a.com/', '<b>'))).toBeNull()
  })
})
