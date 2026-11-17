import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/storage/database'
import { BookmarkStore } from '../../src/main/bookmarks/BookmarkStore'
import { ReadingListStore } from '../../src/main/reading/ReadingListStore'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { Vault } from '../../src/main/passwords/Vault'
import { BackupService, type BackupSources } from '../../src/main/backup/BackupService'
import { openBackup, sealBackup } from '../../src/main/backup/backup-format'

const kdf = { N: 1024, r: 8, p: 1 }
const MASTER = 'uzun bir ana şifre 42'
const BACKUP = 'yedek dosyası şifresi 1'

const dbs: Database[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

/** One "computer": its stores and a pretend file system. */
function computer(files: Map<string, string>) {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const bookmarks = new BookmarkStore(db)
  const readingList = new ReadingListStore(db)
  const settings = new SettingsStore(db)
  const vault = new Vault(db, { kdf })
  const sources: BackupSources = {
    bookmarks,
    readingList,
    settings,
    vault,
    chooseSavePath: () => Promise.resolve('C:\\USB\\Teneke-yedek.teneke'),
    chooseOpenPath: () =>
      Promise.resolve(
        files.has('C:\\USB\\Teneke-yedek.teneke') ? 'C:\\USB\\Teneke-yedek.teneke' : null
      ),
    writeFile: (path, text) => {
      files.set(path, text)
      return Promise.resolve()
    },
    readFile: (path) => Promise.resolve(files.get(path) ?? ''),
    kdf
  }
  return { bookmarks, readingList, settings, vault, backup: new BackupService(sources) }
}

describe('backup file format', () => {
  const content = {
    createdAt: 1,
    bookmarks: [{ url: 'https://a.com/', title: 'A' }],
    readingList: [],
    settings: { theme: 'light' },
    passwords: null
  }

  it('opens only with its password; nothing readable inside', async () => {
    const text = await sealBackup(content, BACKUP, kdf)
    expect(text).not.toContain('a.com')
    expect(await openBackup(text, BACKUP)).toEqual({ ok: true, content })
    expect(await openBackup(text, 'yanlış yanlış yanlış')).toEqual({ ok: false, reason: 'wrong' })
  })

  it('refuses other files, changed files and huge costs', async () => {
    expect(await openBackup('not json', BACKUP)).toEqual({ ok: false, reason: 'invalid' })
    expect(await openBackup('{"format":"x"}', BACKUP)).toEqual({ ok: false, reason: 'invalid' })
    const envelope = JSON.parse(await sealBackup(content, BACKUP, kdf)) as Record<string, unknown>
    const changed = Buffer.from(String(envelope.data), 'base64')
    changed.writeUInt8(changed.readUInt8(changed.length - 1) ^ 1, changed.length - 1)
    expect(
      await openBackup(JSON.stringify({ ...envelope, data: changed.toString('base64') }), BACKUP)
    ).toEqual({ ok: false, reason: 'wrong' })
    expect(
      await openBackup(JSON.stringify({ ...envelope, kdf: { N: 2 ** 20, r: 8, p: 1 } }), BACKUP)
    ).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('BackupService', () => {
  it('moves bookmarks, reading list, settings and passwords to another computer', async () => {
    const files = new Map<string, string>()
    const old = computer(files)
    old.bookmarks.add('https://haber.com/', 'Haber')
    old.readingList.add('https://yazi.com/1', 'Yazı')
    old.settings.set('theme', 'light')
    old.settings.set('downloadDirectory', 'C:\\Users\\Eski\\İndirilenler')
    await old.vault.setup(MASTER)
    old.vault.save('https://giris.example.com', 'ata', 'gizli-1')

    expect(await old.backup.create(BACKUP, 'yanlış yanlış yanlış', null)).toMatchObject({
      ok: false,
      reason: 'wrong-master'
    })
    expect(await old.backup.create('kısa', null, null)).toMatchObject({ ok: false, reason: 'weak' })
    expect(await old.backup.create(BACKUP, MASTER, null)).toEqual({
      ok: true,
      fileName: 'Teneke-yedek.teneke',
      bookmarks: 1,
      readingList: 1,
      passwords: 1
    })
    const saved = files.get('C:\\USB\\Teneke-yedek.teneke') ?? ''
    expect(saved).not.toContain('gizli-1')
    expect(saved).not.toContain('haber.com')

    const fresh = computer(files)
    expect(await fresh.backup.restore('yanlış yanlış yanlış', null)).toEqual({
      ok: false,
      reason: 'wrong'
    })
    // No vault yet: everything else comes, the passwords wait.
    const first = await fresh.backup.restore(BACKUP, null)
    expect(first).toMatchObject({ ok: true, bookmarks: 1, readingList: 1, passwordsSkipped: 1 })
    expect(fresh.bookmarks.list().map((b) => b.url)).toEqual(['https://haber.com/'])
    expect(fresh.settings.get().theme).toBe('light')
    expect(fresh.settings.get().downloadDirectory).toBeNull()

    await fresh.vault.setup('yeni bilgisayar şifresi')
    const second = await fresh.backup.restore(BACKUP, null)
    // Nothing doubled; the passwords now go in.
    expect(second).toMatchObject({ ok: true, bookmarks: 0, readingList: 0, passwords: 1 })
    expect(fresh.vault.accountsFor('https://giris.example.com')).toMatchObject([
      { username: 'ata', password: 'gizli-1' }
    ])
  })

  it('a cancelled dialog changes nothing', async () => {
    const files = new Map<string, string>()
    const one = computer(files)
    expect(await one.backup.restore(BACKUP, null)).toEqual({ ok: false, reason: 'cancelled' })
  })
})
