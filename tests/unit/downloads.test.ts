import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Session } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isDangerousFileName } from '../../src/main/downloads/dangerous-types'
import {
  downloadSource,
  DownloadManager,
  MAX_PENDING_DANGEROUS,
  type DangerousDownload
} from '../../src/main/downloads/DownloadManager'

describe('isDangerousFileName', () => {
  it.each([
    'setup.exe',
    'SETUP.EXE',
    'fatura.pdf.exe',
    'kur.msi',
    'run.bat',
    'run.cmd',
    'script.ps1',
    'x.vbs',
    'x.js',
    'app.jar',
    'screen.scr',
    'kisayol.lnk',
    'page.hta',
    'ayar.reg',
    'disk.iso',
    'mac.dmg',
    'linux.AppImage'
  ])('%s is dangerous', (name) => {
    expect(isDangerousFileName(name)).toBe(true)
  })

  it.each(['rapor.pdf', 'foto.jpg', 'notlar.txt', 'arsiv.zip', 'tablo.xlsx', 'exe', 'readme'])(
    '%s is not',
    (name) => {
      expect(isDangerousFileName(name)).toBe(false)
    }
  )
})

describe('downloadSource', () => {
  it.each([
    ['https://cdn.example.com/a/setup.exe?x=1', 'https://example.com/', 'cdn.example.com'],
    ['http://127.0.0.1:8080/x.exe', '', '127.0.0.1:8080'],
    ['blob:https://site.com/1f2e', 'https://site.com/page', 'site.com'],
    ['data:application/octet-stream;base64,AAAA', 'https://page.com/x', 'page.com'],
    ['data:application/octet-stream;base64,AAAA', 'about:blank', 'bilinmeyen kaynak'],
    ['file:///C:/x.exe', '', 'bilinmeyen kaynak']
  ])('%s (page %s) → %s', (download, page, expected) => {
    expect(downloadSource(download, page)).toBe(expected)
  })
})

// --- DownloadManager with a fake session and fake download items -----------

class FakeItem extends EventEmitter {
  savePath = ''
  constructor(
    private readonly name: string,
    private readonly url = 'https://files.example.com/' + name
  ) {
    super()
  }
  getFilename(): string {
    return this.name
  }
  getURL(): string {
    return this.url
  }
  setSavePath(path: string): void {
    this.savePath = path
  }
  getSavePath(): string {
    return this.savePath
  }
  /** What Chromium does: writes the file, then reports the end state. */
  finish(state: 'completed' | 'cancelled' | 'interrupted' = 'completed'): void {
    if (state === 'completed') writeFileSync(this.savePath, `content of ${this.name}`)
    this.emit('done', {}, state)
  }
}

let root: string
let pending: string
let downloads: string | null
let session: EventEmitter
let questions: DangerousDownload[]
let answer: boolean
let savePath: string | null

function start(): DownloadManager {
  const manager = new DownloadManager({
    session: session as unknown as Session,
    pendingDirectory: pending,
    downloadDirectory: () => downloads,
    confirmKeep: (download) => {
      questions.push(download)
      return Promise.resolve(answer)
    },
    chooseSavePath: () => Promise.resolve(savePath)
  })
  manager.install()
  return manager
}

/** Starts a download; returns the item and whether it was cancelled. */
function download(item: FakeItem, page = 'https://example.com/'): { cancelled: boolean } {
  const event = { cancelled: false, preventDefault: () => (event.cancelled = true) }
  session.emit('will-download', event, item, { getURL: () => page })
  return event
}

const pendingFolders = (): string[] => (existsSync(pending) ? readdirSync(pending) : [])

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'teneke-dl-'))
  pending = join(root, 'Pending Downloads')
  downloads = join(root, 'Downloads')
  mkdirSync(downloads)
  session = new EventEmitter()
  questions = []
  answer = false
  savePath = null
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('DownloadManager', () => {
  it('saves ordinary files straight into the download folder (name cleaned)', () => {
    start()
    const item = new FakeItem('..\\..\\rapor.pdf')
    download(item)
    expect(item.savePath).toBe(join(root, 'Downloads', 'rapor.pdf'))
    expect(questions).toEqual([])
  })

  it('leaves ordinary files to the save dialog when no folder is set', () => {
    downloads = null
    start()
    const item = new FakeItem('rapor.pdf')
    download(item)
    expect(item.savePath).toBe('')
  })

  it('downloads dangerous files into the hidden pending folder, not the download folder', () => {
    start()
    const item = new FakeItem('setup.exe')
    download(item)
    expect(item.savePath.startsWith(pending)).toBe(true)
    expect(item.savePath.endsWith('setup.exe')).toBe(true)
    // Nothing asked before the file is complete.
    expect(questions).toEqual([])
  })

  it('"Delete" (or closing the question) removes the file', async () => {
    start()
    const item = new FakeItem('setup.exe', 'https://evil.example/setup.exe')
    download(item)
    item.finish()
    await vi.waitFor(() => {
      expect(questions).toEqual([{ fileName: 'setup.exe', source: 'evil.example' }])
      expect(pendingFolders()).toEqual([])
    })
    expect(readdirSync(join(root, 'Downloads'))).toEqual([])
  })

  it('"Keep" moves the file into the download folder without overwriting', async () => {
    writeFileSync(join(root, 'Downloads', 'setup.exe'), 'older file')
    answer = true
    start()
    const item = new FakeItem('setup.exe')
    download(item)
    item.finish()
    await vi.waitFor(() => {
      expect(pendingFolders()).toEqual([])
    })
    expect(readdirSync(join(root, 'Downloads')).sort()).toEqual(['setup (1).exe', 'setup.exe'])
    expect(readFileSync(join(root, 'Downloads', 'setup (1).exe'), 'utf8')).toBe(
      'content of setup.exe'
    )
    expect(readFileSync(join(root, 'Downloads', 'setup.exe'), 'utf8')).toBe('older file')
  })

  it('"Keep" without a download folder asks where to save; cancelling deletes', async () => {
    downloads = null
    answer = true
    savePath = join(root, 'chosen.exe')
    start()
    const kept = new FakeItem('setup.exe')
    download(kept)
    kept.finish()
    await vi.waitFor(() => {
      expect(existsSync(join(root, 'chosen.exe'))).toBe(true)
    })

    savePath = null
    const cancelled = new FakeItem('other.exe')
    download(cancelled)
    cancelled.finish()
    await vi.waitFor(() => {
      expect(questions).toHaveLength(2)
      expect(pendingFolders()).toEqual([])
    })
  })

  it('cancelled or broken downloads are cleaned up without a question', async () => {
    start()
    const item = new FakeItem('setup.exe')
    download(item)
    mkdirSync(join(item.savePath, '..'), { recursive: true })
    writeFileSync(item.savePath + '.crdownload', 'partial')
    item.finish('interrupted')
    await vi.waitFor(() => {
      expect(pendingFolders()).toEqual([])
    })
    expect(questions).toEqual([])
  })

  it('asks one question at a time, in order', async () => {
    let release: (keep: boolean) => void = () => undefined
    const manager = new DownloadManager({
      session: session as unknown as Session,
      pendingDirectory: pending,
      downloadDirectory: () => downloads,
      confirmKeep: (d) => {
        questions.push(d)
        return new Promise((resolve) => (release = resolve))
      },
      chooseSavePath: () => Promise.resolve(null)
    })
    manager.install()
    const first = new FakeItem('a.exe')
    const second = new FakeItem('b.exe')
    download(first)
    download(second)
    first.finish()
    second.finish()
    await vi.waitFor(() => {
      expect(questions.map((q) => q.fileName)).toEqual(['a.exe'])
    })
    release(false)
    await vi.waitFor(() => {
      expect(questions.map((q) => q.fileName)).toEqual(['a.exe', 'b.exe'])
    })
    release(false)
    await vi.waitFor(() => {
      expect(pendingFolders()).toEqual([])
    })
  })

  it(`cancels dangerous downloads beyond ${String(MAX_PENDING_DANGEROUS)} at once`, () => {
    start()
    const results = Array.from({ length: MAX_PENDING_DANGEROUS + 2 }, (_, i) =>
      download(new FakeItem(`x${String(i)}.exe`))
    )
    expect(results.map((r) => r.cancelled)).toEqual([
      ...Array<boolean>(MAX_PENDING_DANGEROUS).fill(false),
      true,
      true
    ])
    // Ordinary files are never limited.
    expect(download(new FakeItem('rapor.pdf')).cancelled).toBe(false)
  })

  it('removes leftovers from an earlier run at start and on quit', () => {
    mkdirSync(join(pending, '7'), { recursive: true })
    writeFileSync(join(pending, '7', 'old.exe'), 'left behind')
    const manager = start()
    expect(existsSync(pending)).toBe(false)

    download(new FakeItem('setup.exe'))
    expect(pendingFolders()).toHaveLength(1)
    manager.dispose()
    expect(existsSync(pending)).toBe(false)
  })
})

describe('disguised program names', () => {
  it('a right-to-left override cannot hide ".exe" from the danger check', () => {
    start()
    const item = new FakeItem('fatura‮fdp.exe')
    download(item)
    expect(item.savePath.startsWith(pending)).toBe(true)
    expect(item.savePath.endsWith('faturafdp.exe')).toBe(true)
  })

  it('a zero-width character inside the extension is still caught', () => {
    start()
    const item = new FakeItem('setup.e​xe')
    download(item)
    expect(item.savePath.startsWith(pending)).toBe(true)
  })
})
