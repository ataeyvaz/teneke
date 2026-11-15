// Verifies the Windows installer (release/Teneke-Setup-<version>.exe) after
// `npm run dist`:
//  1. it installs silently, for the current user, into a throw-away folder;
//  2. the installed browser starts (own throw-away profile) and loads its UI;
//  3. the uninstaller removes the program, its shortcuts and its entry in
//     "Apps & features" — and keeps no other trace.
// The owner's real profile is never used. Windows only.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const INSTALLER = join('release', `Teneke-Setup-${version}.exe`)
const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'

let failed = 0
function check(ok, label) {
  console.log(`  ${ok ? '✓' : '✗'} ${label}`)
  if (!ok) failed++
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Runs a program and waits for it to exit; resolves with its exit code. */
function run(file, args) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { stdio: 'ignore', windowsVerbatimArguments: true })
    child.on('exit', (code) => resolve(code ?? -1))
    child.on('error', () => resolve(-1))
  })
}

function uninstallEntry() {
  try {
    const out = execFileSync('reg', ['query', UNINSTALL_KEY, '/s', '/f', 'Teneke', '/d'], {
      encoding: 'utf8'
    })
    return out.includes('Teneke')
  } catch {
    return false
  }
}

const desktopShortcut = join(homedir(), 'Desktop', 'Teneke.lnk')
const startMenuShortcut = join(
  process.env.APPDATA ?? '',
  'Microsoft',
  'Windows',
  'Start Menu',
  'Programs',
  'Teneke.lnk'
)

async function main() {
  if (process.platform !== 'win32') {
    console.log('Windows only; skipped.')
    return
  }
  if (!existsSync(INSTALLER)) {
    console.error(`${INSTALLER} not found: run \`npm run dist\` first.`)
    process.exit(1)
  }
  const hadDesktopShortcut = existsSync(desktopShortcut)
  const dir = mkdtempSync(join(tmpdir(), 'teneke-install-'))
  const installDir = join(dir, 'app')
  const profile = join(dir, 'profile')

  console.log('Install')
  // NSIS: /S silent, /D=<folder> (must be last, unquoted).
  const code = await run(INSTALLER, ['/S', `/D=${installDir}`])
  check(code === 0, `installer exits with 0 (${String(code)})`)
  const exe = join(installDir, 'Teneke.exe')
  check(existsSync(exe), 'Teneke.exe installed into the chosen folder')
  check(existsSync(join(installDir, 'resources', 'app.asar')), 'app.asar installed')
  check(existsSync(startMenuShortcut), 'Start menu shortcut created')
  check(uninstallEntry(), 'listed in "Apps & features" (current user)')

  console.log('Run')
  const port = 9300 + Math.floor(Math.random() * 500)
  const child = spawn(
    exe,
    [`--user-data-dir=${profile}`, `--remote-debugging-port=${String(port)}`],
    {
      stdio: 'ignore'
    }
  )
  try {
    let browser = null
    for (let i = 0; i < 40 && !browser; i++) {
      await wait(500)
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${String(port)}`).catch(() => null)
    }
    check(browser !== null, 'the installed browser starts')
    if (browser) {
      await wait(3000)
      const urls = browser
        .contexts()
        .flatMap((c) => c.pages())
        .map((p) => p.url())
      check(urls.includes('app://ui/index.html'), 'its UI loads from app://ui')
      await browser.close().catch(() => undefined)
    }
  } finally {
    child.kill()
    await wait(2000)
  }

  console.log('Uninstall')
  const uninstaller = join(installDir, 'Uninstall Teneke.exe')
  check(existsSync(uninstaller), 'uninstaller present')
  // _?= keeps it from copying itself elsewhere, so it is waited for.
  const removed = await run(uninstaller, ['/S', `_?=${installDir}`])
  check(removed === 0, `uninstaller exits with 0 (${String(removed)})`)
  await wait(1500)
  check(!existsSync(exe), 'program removed')
  check(!existsSync(startMenuShortcut), 'Start menu shortcut removed')
  if (!hadDesktopShortcut) check(!existsSync(desktopShortcut), 'desktop shortcut removed')
  check(!uninstallEntry(), 'no longer listed in "Apps & features"')

  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  if (failed > 0) {
    console.error(`\n${String(failed)} check(s) FAILED`)
    process.exit(1)
  }
  console.log('\nAll installer checks passed')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
