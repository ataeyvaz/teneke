// Developer tool, run by hand when the start page site list changes:
//   node scripts/fetch-start-icons.mjs
// Downloads one 64 px PNG (or JPEG) icon per built-in site (src/shared/start-sites.ts)
// into src/renderer/src/assets/start-icons/<id>.png|jpg. The icons are committed
// and bundled with the app, so the start page itself never contacts any site
// (owner's decision 2026-11-13). Source: Google's favicon service, which
// returns a PNG for every site (sites' own icons come as ICO/SVG/PNG).
// Only the sites' public addresses are sent.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LIST = join('src', 'shared', 'start-sites.ts')
const OUT = join('src', 'renderer', 'src', 'assets', 'start-icons')
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff])
const MAX_BYTES = 64 * 1024
// The service has no icon for some web-app hosts: use the brand's main site.
const ICON_HOST = {
  whatsapp: 'whatsapp.com',
  outlook: 'outlook.com',
  'proton-mail': 'proton.me',
  openstreetmap: 'openstreetmap.org',
  ebay: 'ebay.com',
  'google-maps': 'maps.google.com'
}

const source = readFileSync(LIST, 'utf8')
const sites = [...source.matchAll(/id: '([a-z0-9-]+)', name: '[^']+', url: '([^']+)'/g)].map(
  ([, id, url]) => ({ id, page: ICON_HOST[id] ? `https://${ICON_HOST[id]}/` : url })
)
if (sites.length === 0) throw new Error(`No sites found in ${LIST}`)
mkdirSync(OUT, { recursive: true })

let failed = 0
for (const { id, page } of sites) {
  // The full address (not just the host) picks the right app icon on shared
  // hosts, e.g. Gmail / Maps / Drive instead of Google's "G".
  const url = `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(page)}&sz=64`
  try {
    const response = await fetch(url, { redirect: 'follow', credentials: 'omit' })
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > MAX_BYTES) throw new Error(`too large (${String(bytes.length)} bytes)`)
    // Some icons come as JPEG; anything else (HTML error pages...) is refused.
    const ext = bytes.subarray(0, 8).equals(PNG_SIGNATURE)
      ? 'png'
      : bytes.subarray(0, 3).equals(JPEG_SIGNATURE)
        ? 'jpg'
        : null
    if (ext === null) throw new Error('not a PNG or JPEG image')
    for (const old of ['png', 'jpg']) rmSync(join(OUT, `${id}.${old}`), { force: true })
    writeFileSync(join(OUT, `${id}.${ext}`), bytes)
    console.log(`ok   ${id} (${page}, ${String(bytes.length)} bytes)`)
  } catch (error) {
    failed++
    console.error(`FAIL ${id} (${page}): ${error instanceof Error ? error.message : String(error)}`)
  }
}
console.log(`${String(sites.length - failed)}/${String(sites.length)} icons saved to ${OUT}`)
if (failed > 0) process.exitCode = 1
