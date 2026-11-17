import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/storage/database'
import { FREE_ATTEMPTS, Vault, isStrongEnough } from '../../src/main/passwords/Vault'
import {
  decrypt,
  encrypt,
  newRecoveryCode,
  newSealKeys,
  normalizeRecoveryCode,
  openSealed,
  privateKeyFrom,
  randomKey,
  seal
} from '../../src/main/passwords/vault-crypto'

// Cheap scrypt for tests (the real cost is DEFAULT_KDF).
const kdf = { N: 1024, r: 8, p: 1 }
const MASTER = 'uzun bir ana şifre 42'
const SITE = 'https://giris.example.com'

let db: Database | null = null
let clock = 1_000_000

function newVault(): Vault {
  db = openDatabase(':memory:')
  return new Vault(db, { kdf, now: () => clock })
}

afterEach(() => {
  db?.close()
  db = null
})

async function readyVault(): Promise<{ vault: Vault; code: string }> {
  const vault = newVault()
  const result = await vault.setup(MASTER)
  if (!result.ok) throw new Error('setup failed')
  return { vault, code: result.recoveryCode }
}

describe('crypto building blocks', () => {
  it('encrypts and refuses a wrong key, a changed blob or another place', () => {
    const key = randomKey()
    const blob = encrypt(key, Buffer.from('gizli'), 'a')
    expect(decrypt(key, blob, 'a')?.toString()).toBe('gizli')
    expect(decrypt(randomKey(), blob, 'a')).toBeNull()
    expect(decrypt(key, blob, 'b')).toBeNull()
    const changed = Buffer.from(blob)
    changed.writeUInt8(changed.readUInt8(changed.length - 1) ^ 1, changed.length - 1)
    expect(decrypt(key, changed, 'a')).toBeNull()
    expect(decrypt(key, Buffer.alloc(5), 'a')).toBeNull()
  })

  it('a sealed box opens only with its private key', () => {
    const keys = newSealKeys()
    const sealed = seal(keys.publicKey, Buffer.from('yeni şifre'), 'x')
    expect(openSealed(privateKeyFrom(keys.privateKey), sealed, 'x')?.toString()).toBe('yeni şifre')
    expect(openSealed(privateKeyFrom(newSealKeys().privateKey), sealed, 'x')).toBeNull()
    expect(openSealed(privateKeyFrom(keys.privateKey), sealed, 'y')).toBeNull()
  })

  it('recovery codes are readable groups and forgive dashes, case and look-alikes', () => {
    const code = newRecoveryCode()
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/)
    expect(newRecoveryCode()).not.toBe(code)
    expect(normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' '))).toBe(
      code.replace(/-/g, '')
    )
    expect(normalizeRecoveryCode('O'.repeat(26))).toBe('0'.repeat(26))
    expect(normalizeRecoveryCode('too short')).toBeNull()
    expect(normalizeRecoveryCode('U'.repeat(26))).toBeNull()
  })

  it('a master password needs 12 characters', () => {
    expect(isStrongEnough('kısa')).toBe(false)
    expect(isStrongEnough('çğıöşüçğıöşü')).toBe(true)
  })
})

describe('Vault', () => {
  it('starts without a vault; setup opens it and gives a recovery code', async () => {
    const vault = newVault()
    expect(vault.state()).toBe('none')
    expect(await vault.setup('kısa')).toEqual({ ok: false, retryInMs: 0, reason: 'weak' })
    const { vault: ready, code } = await readyVault()
    expect(ready.state()).toBe('unlocked')
    expect(normalizeRecoveryCode(code)).not.toBeNull()
    expect(await ready.setup(MASTER)).toMatchObject({ ok: false, reason: 'exists' })
  })

  it('nothing readable is stored: no password, user name or key in the database', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata@example.com', 'Sifre-123!')
    const dump = JSON.stringify(
      [
        ...(db?.prepare('SELECT * FROM vault').all() ?? []),
        ...(db?.prepare('SELECT * FROM credentials').all() ?? [])
      ],
      (_k, v: unknown) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v)
    )
    expect(dump).not.toContain('Sifre-123!')
    expect(dump).not.toContain('ata@example.com')
    expect(dump).not.toContain(MASTER)
  })

  it('saves, fills only the exact origin, and locks', async () => {
    const { vault } = await readyVault()
    expect(vault.save(SITE, 'ata', 'p1')).toBe(true)
    expect(vault.accountsFor(SITE)).toEqual([
      { id: expect.any(Number) as number, username: 'ata', password: 'p1' }
    ])
    expect(vault.accountsFor('https://example.com')).toEqual([])
    expect(vault.accountsFor('http://giris.example.com')).toEqual([])
    vault.lock()
    expect(vault.state()).toBe('locked')
    expect(vault.accountsFor(SITE)).toEqual([])
    expect(vault.list()).toEqual([])
    expect(vault.hasSavedFor(SITE)).toBe(true)
  })

  it('unlocks with the master password only', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    vault.lock()
    expect(await vault.unlock('yanlış ana şifre 00')).toEqual({ ok: false, retryInMs: 0 })
    expect(vault.state()).toBe('locked')
    expect(await vault.unlock(MASTER)).toEqual({ ok: true })
    expect(vault.accountsFor(SITE)[0]?.password).toBe('p1')
  })

  it('wrong tries make the next ones wait, growing; a right one resets', async () => {
    const { vault } = await readyVault()
    vault.lock()
    for (let i = 1; i < FREE_ATTEMPTS; i++) {
      expect(await vault.unlock('yanlış yanlış yanlış')).toEqual({ ok: false, retryInMs: 0 })
    }
    expect(await vault.unlock('yanlış yanlış yanlış')).toEqual({ ok: false, retryInMs: 5000 })
    // While waiting, even the right password is not tried.
    expect(await vault.unlock(MASTER)).toEqual({ ok: false, retryInMs: 5000 })
    clock += 5000
    expect(await vault.unlock('yanlış yanlış yanlış')).toEqual({ ok: false, retryInMs: 10_000 })
    clock += 10_000
    expect(await vault.unlock(MASTER)).toEqual({ ok: true })
    vault.lock()
    expect(await vault.unlock('yanlış yanlış yanlış')).toEqual({ ok: false, retryInMs: 0 })
  })

  it('logins saved while locked are kept sealed and readable after unlocking', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'eski')
    vault.lock()
    expect(vault.compare(SITE, 'ata', 'yeni')).toBe('unknown')
    expect(vault.save(SITE, 'ata', 'yeni')).toBe(true)
    expect(vault.save('https://other.com', 'veli', 'v1')).toBe(true)
    await vault.unlock(MASTER)
    expect(vault.accountsFor(SITE).map((a) => a.password)).toEqual(['yeni'])
    expect(vault.list().map((e) => e.origin)).toEqual([SITE, 'https://other.com'])
  })

  it('compares a login with the saved ones', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    expect(vault.compare(SITE, 'ata', 'p1')).toBe('same')
    expect(vault.compare(SITE, 'ata', 'p2')).toBe('changed')
    expect(vault.compare(SITE, 'veli', 'p1')).toBe('new')
  })

  it('the recovery code opens it, sets a new master password and gives a new code', async () => {
    const { vault, code } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    vault.lock()
    expect(await vault.recover(code, 'kısa')).toMatchObject({ ok: false, reason: 'weak' })
    expect(
      await vault.recover('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA', 'yeni ana şifre 2026')
    ).toMatchObject({
      ok: false,
      reason: 'wrong'
    })
    const result = await vault.recover(code.toLowerCase(), 'yeni ana şifre 2026')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.recoveryCode).not.toBe(code)
    expect(vault.accountsFor(SITE)[0]?.password).toBe('p1')
    vault.lock()
    expect((await vault.unlock(MASTER)).ok).toBe(false)
    expect((await vault.recover(code, 'başka ana şifre 99')).ok).toBe(false)
    expect((await vault.unlock('yeni ana şifre 2026')).ok).toBe(true)
    vault.lock()
    expect((await vault.recover(result.recoveryCode, 'üçüncü ana şifre 7')).ok).toBe(true)
  })

  it('changes the master password; the old one stops working', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    expect(await vault.changePassword('yanlış yanlış yanlış', 'yeni ana şifre 2026')).toMatchObject(
      {
        ok: false,
        reason: 'wrong'
      }
    )
    expect(await vault.changePassword(MASTER, 'kısa')).toMatchObject({ ok: false, reason: 'weak' })
    expect(await vault.changePassword(MASTER, 'yeni ana şifre 2026')).toEqual({ ok: true })
    vault.lock()
    expect((await vault.unlock(MASTER)).ok).toBe(false)
    expect((await vault.unlock('yeni ana şifre 2026')).ok).toBe(true)
    expect(vault.reveal(vault.list()[0]?.id ?? 0)).toBe('p1')
  })

  it('lists, reveals, edits and removes; nothing while locked', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    const [entry] = vault.list()
    expect(entry).toEqual({ id: expect.any(Number) as number, origin: SITE, username: 'ata' })
    const id = entry?.id ?? 0
    expect(vault.reveal(id)).toBe('p1')
    expect(vault.update(id, 'ata2', 'p2')).toBe(true)
    expect(vault.accountsFor(SITE)).toMatchObject([{ username: 'ata2', password: 'p2' }])
    vault.lock()
    expect(vault.reveal(id)).toBeNull()
    expect(vault.update(id, 'x', 'y')).toBe(false)
    expect(vault.remove(id)).toBe(false)
    await vault.unlock(MASTER)
    expect(vault.remove(id)).toBe(true)
    expect(vault.list()).toEqual([])
  })

  it('a login moved to another site in the database is not readable there', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    db?.prepare("UPDATE credentials SET origin = 'https://evil.example'").run()
    expect(vault.accountsFor('https://evil.example')).toEqual([])
    expect(vault.list()).toEqual([])
  })

  it('imports many, updating the same account and skipping the same password', async () => {
    const { vault } = await readyVault()
    vault.save(SITE, 'ata', 'p1')
    expect(
      vault.importMany([
        { origin: SITE, username: 'ata', password: 'p1' },
        { origin: SITE, username: 'ata', password: 'p2' },
        { origin: 'https://b.com', username: 'b', password: 'q' }
      ])
    ).toEqual({ added: 1, updated: 1, skipped: 1 })
    vault.lock()
    expect(vault.importMany([{ origin: 'https://c.com', username: 'c', password: 'r' }])).toEqual({
      added: 0,
      updated: 0,
      skipped: 1
    })
  })

  it('"never save" sites, and reset deletes everything', async () => {
    const { vault } = await readyVault()
    vault.setNever(SITE, true)
    expect(vault.isNever(SITE)).toBe(true)
    expect(vault.neverSites()).toEqual([SITE])
    vault.save(SITE, 'ata', 'p1')
    vault.reset()
    expect(vault.state()).toBe('none')
    expect(vault.hasSavedFor(SITE)).toBe(false)
    expect(vault.neverSites()).toEqual([])
    expect(vault.save(SITE, 'ata', 'p1')).toBe(false)
  })

  it('tells listeners about changes', async () => {
    const vault = newVault()
    let calls = 0
    vault.onChange(() => calls++)
    await vault.setup(MASTER)
    vault.lock()
    expect(calls).toBeGreaterThanOrEqual(2)
  })
})
