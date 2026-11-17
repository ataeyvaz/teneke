import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PasswordPrompt } from '../../src/shared/passwords'
import { openDatabase, type Database } from '../../src/main/storage/database'
import { Vault } from '../../src/main/passwords/Vault'
import { PasswordBar } from '../../src/main/passwords/PasswordBar'
import { PasswordService, VIEW_MS } from '../../src/main/passwords/PasswordService'
import {
  HAS_LOGIN_FIELD,
  READ_LOGIN,
  fillScript,
  parseReadLogin
} from '../../src/main/passwords/page-scripts'

const kdf = { N: 1024, r: 8, p: 1 }
const MASTER = 'uzun bir ana şifre 42'
const URL_A = 'https://giris.example.com/login'
const ORIGIN_A = 'https://giris.example.com'

let db: Database | null = null
let clock = 1_000_000
afterEach(() => {
  db?.close()
  db = null
})

async function vaultWithMaster(): Promise<Vault> {
  db = openDatabase(':memory:')
  const vault = new Vault(db, { kdf, now: () => clock })
  await vault.setup(MASTER)
  return vault
}

type Handler = () => void
/** A page: answers READ_LOGIN with `login`, HAS_LOGIN_FIELD with `hasField`, records fills. */
function fakePage(url = URL_A) {
  const handlers = new Map<string, Handler[]>()
  const page = {
    id: 3,
    url,
    login: null as unknown,
    hasField: true as unknown,
    fills: [] as string[],
    isDestroyed: () => false,
    getURL: () => page.url,
    executeJavaScriptInIsolatedWorld: vi.fn((_world: number, [script]: { code: string }[]) => {
      const code = script?.code ?? ''
      if (code === READ_LOGIN) return Promise.resolve(page.login)
      if (code === HAS_LOGIN_FIELD) return Promise.resolve(page.hasField)
      page.fills.push(code)
      return Promise.resolve('filled')
    }),
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
      return page
    },
    emit: (event: string) => {
      for (const handler of handlers.get(event) ?? []) handler()
    }
  }
  return page
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

function bar(vault: Vault, canSave = true) {
  const shown: (PasswordPrompt | null)[] = []
  const held = vi.fn()
  const passwordBar = new PasswordBar({
    vault,
    canSave,
    send: (prompt) => shown.push(prompt),
    saveWithoutVault: held,
    now: () => clock
  })
  return { passwordBar, shown, held, last: () => shown.at(-1) ?? null }
}

describe('parseReadLogin', () => {
  it('takes only well-formed answers', () => {
    expect(parseReadLogin({ username: 'a', password: 'p' })).toEqual({
      kind: 'login',
      username: 'a',
      password: 'p'
    })
    expect(parseReadLogin({ username: 'a' })).toEqual({ kind: 'username', username: 'a' })
    expect(parseReadLogin({ username: '' })).toBeNull()
    expect(parseReadLogin({ username: 'a', password: '' })).toBeNull()
    expect(parseReadLogin({ username: 1, password: 'p' })).toBeNull()
    expect(parseReadLogin({ username: 'a', password: 'x'.repeat(2000) })).toBeNull()
    expect(parseReadLogin('a')).toBeNull()
    expect(parseReadLogin(null)).toBeNull()
  })

  it('the fill script carries values as data, never as code', () => {
    const script = fillScript(ORIGIN_A, 'a"); alert(1); ("', '</script>`${x}`')
    expect(script).toContain(`if (location.origin !== origin) return 'none'`)
    expect(script).toContain(JSON.stringify('a"); alert(1); ("'))
    expect(script).toContain(JSON.stringify('</script>`${x}`'))
    expect(script).not.toMatch(/\.submit\(|requestSubmit|click\(\)/)
  })
})

describe('PasswordBar', () => {
  it('offers to save after a login and the page moving on', async () => {
    const vault = await vaultWithMaster()
    const { passwordBar, last } = bar(vault)
    const page = fakePage()
    passwordBar.attach(page as never)
    page.login = { username: 'ata', password: 'p1' }
    passwordBar.noteInput(page as never)
    await flush()
    expect(last()).toBeNull()
    page.emit('did-navigate')
    expect(last()).toEqual({
      kind: 'save',
      site: 'giris.example.com',
      username: 'ata',
      update: false
    })
    expect(passwordBar.answerSave('save')).toBe(true)
    expect(vault.accountsFor(ORIGIN_A)).toMatchObject([{ username: 'ata', password: 'p1' }])
    expect(passwordBar.answerSave('save')).toBe(false)
  })

  it('never offers in private windows, on http sites or "never" sites', async () => {
    const vault = await vaultWithMaster()
    const page = fakePage()
    page.login = { username: 'ata', password: 'p1' }
    const priv = bar(vault, false)
    priv.passwordBar.attach(page as never)
    priv.passwordBar.noteInput(page as never)
    page.emit('did-navigate')
    expect(page.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalledWith(expect.anything(), [
      { code: READ_LOGIN }
    ])
    const http = fakePage('http://plain.example.com/')
    const normal = bar(vault)
    normal.passwordBar.noteInput(http as never)
    expect(http.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    vault.setNever(ORIGIN_A, true)
    normal.passwordBar.noteInput(page as never)
    expect(page.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
  })

  it('uses the user name typed on the first step of a two-step login', async () => {
    const vault = await vaultWithMaster()
    const { passwordBar, last } = bar(vault)
    const page = fakePage()
    passwordBar.attach(page as never)
    page.login = { username: 'ata@example.com' }
    passwordBar.noteInput(page as never)
    await flush()
    page.login = { username: '', password: 'p1' }
    passwordBar.noteInput(page as never)
    await flush()
    page.emit('did-navigate')
    expect(last()).toMatchObject({ kind: 'save', username: 'ata@example.com' })
  })

  it('"save" before a vault exists hands the login over (settings open to create one)', async () => {
    db = openDatabase(':memory:')
    const vault = new Vault(db, { kdf })
    const { passwordBar, held } = bar(vault)
    const page = fakePage()
    passwordBar.attach(page as never)
    page.login = { username: 'ata', password: 'p1' }
    passwordBar.noteInput(page as never)
    await flush()
    page.emit('did-navigate')
    passwordBar.answerSave('save')
    expect(held).toHaveBeenCalledWith({ origin: ORIGIN_A, username: 'ata', password: 'p1' })
  })

  it('fills one account by itself; asks which for several; asks to unlock when locked', async () => {
    const vault = await vaultWithMaster()
    vault.save(ORIGIN_A, 'ata', 'p1')
    const { passwordBar, last } = bar(vault)
    const page = fakePage()
    passwordBar.attach(page as never)
    page.emit('dom-ready')
    await flush()
    expect(page.fills).toEqual([fillScript(ORIGIN_A, 'ata', 'p1')])

    vault.save(ORIGIN_A, 'veli', 'p2')
    page.emit('dom-ready')
    await flush()
    const prompt = last()
    expect(prompt).toMatchObject({ kind: 'choose', site: 'giris.example.com' })
    const veli =
      prompt?.kind === 'choose' ? prompt.accounts.find((a) => a.username === 'veli') : undefined
    expect(passwordBar.choose(veli?.id ?? 0)).toBe(true)
    await flush()
    expect(page.fills.at(-1)).toBe(fillScript(ORIGIN_A, 'veli', 'p2'))

    vault.lock()
    page.emit('dom-ready')
    await flush()
    expect(last()).toEqual({ kind: 'unlock', site: 'giris.example.com' })
    expect(await passwordBar.unlockAndFill('yanlış yanlış yanlış')).toEqual({
      ok: false,
      retryInMs: 0
    })
    expect(last()).toEqual({ kind: 'unlock', site: 'giris.example.com' })
    expect(await passwordBar.unlockAndFill(MASTER)).toEqual({ ok: true })
    expect(last()).toMatchObject({ kind: 'choose' })
  })

  it('does not ask on pages without a login field, nor again after ✕ on that page', async () => {
    const vault = await vaultWithMaster()
    vault.save(ORIGIN_A, 'ata', 'p1')
    vault.lock()
    const { passwordBar, shown, last } = bar(vault)
    const page = fakePage()
    passwordBar.attach(page as never)
    page.hasField = false
    page.emit('dom-ready')
    await flush()
    expect(shown).toEqual([])
    page.hasField = 'true'
    page.emit('dom-ready')
    await flush()
    expect(shown).toEqual([])
    page.hasField = true
    page.emit('dom-ready')
    await flush()
    expect(last()).toMatchObject({ kind: 'unlock' })
    passwordBar.dismiss()
    page.emit('dom-ready')
    await flush()
    expect(last()).toBeNull()
  })
})

describe('PasswordService', () => {
  it('the list asks for the master password every time; its permission ends', async () => {
    const vault = await vaultWithMaster()
    vault.save(ORIGIN_A, 'ata', 'p1')
    const service = new PasswordService(vault, {
      readImportFile: () => Promise.resolve(null),
      now: () => clock
    })
    const viewer = {}
    const id = vault.list()[0]?.id ?? 0
    expect(service.reveal(viewer, id)).toBeNull()
    expect(await service.list(viewer, 'yanlış yanlış yanlış')).toEqual({ ok: false, retryInMs: 0 })
    expect(service.reveal(viewer, id)).toBeNull()
    expect((await service.list(viewer, MASTER)).ok).toBe(true)
    expect(service.reveal(viewer, id)).toBe('p1')
    // Another window has no permission.
    expect(service.reveal({}, id)).toBeNull()
    // Locking ends it, even after opening again.
    vault.lock()
    await vault.unlock(MASTER)
    expect(service.reveal(viewer, id)).toBeNull()
    expect((await service.list(viewer, MASTER)).ok).toBe(true)
    clock += VIEW_MS + 1
    expect(service.reveal(viewer, id)).toBeNull()
    expect((await service.list(viewer, MASTER)).ok).toBe(true)
    service.endView(viewer)
    expect(service.remove(viewer, id)).toBe(false)
  })

  it('a login held before the vault existed is saved when it is created', async () => {
    db = openDatabase(':memory:')
    const vault = new Vault(db, { kdf })
    const service = new PasswordService(vault, { readImportFile: () => Promise.resolve(null) })
    service.holdLogin({ origin: ORIGIN_A, username: 'ata', password: 'p1' })
    expect((await service.setup(MASTER)).ok).toBe(true)
    expect(vault.accountsFor(ORIGIN_A)).toMatchObject([{ username: 'ata', password: 'p1' }])
  })

  it('imports a Google / Chrome file inside an open list only', async () => {
    const vault = await vaultWithMaster()
    const file =
      'name,url,username,password,note\nA,https://a.com/x,ata,p1,\nB,http://b.com/,b,p,\n'
    const service = new PasswordService(vault, {
      readImportFile: () => Promise.resolve(file),
      now: () => clock
    })
    const viewer = {}
    expect(await service.importFile(viewer, null)).toBeNull()
    await service.list(viewer, MASTER)
    expect(await service.importFile(viewer, null)).toEqual({
      added: 1,
      updated: 0,
      skipped: 1,
      cancelled: false
    })
    expect(vault.accountsFor('https://a.com')).toMatchObject([{ username: 'ata' }])
  })
})
