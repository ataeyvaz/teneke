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
  MAX_LISTED_DOWNLOADS,
  MAX_PENDING_DANGEROUS,
  type DangerousDownload,
  type DownloadManagerOptions
} from '../../src/main/downloads/DownloadManager'
import { taskbarProgress } from '../../src/main/downloads/taskbar-progress'
import { downloadActionArgs } from '../../src/main/ipc/schemas'
import type { DownloadEntry } from '../../src/shared/ipc'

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
  received = 0
  total = 1000
  speed = 0
  paused = false
  resumable = false
  calls: string[] = []
  getReceivedBytes(): number {
    return this.received
  }
  getTotalBytes(): number {
    return this.total
  }
  getCurrentBytesPerSecond(): number {
    return this.speed
  }
  getStartTime(): number {
    return 1_700_000_000.5 // seconds, like Electron
  }
  isPaused(): boolean {
    return this.paused
  }
  canResume(): boolean {
    return this.resumable
  }
  pause(): void {
    this.calls.push('pause')
    this.paused = true
  }
  resume(): void {
    this.calls.push('resume')
    this.paused = false
  }
  cancel(): void {
    this.calls.push('cancel')
    this.emit('done', {}, 'cancelled')
  }
  /** Chromium reports progress. */
  progress(
    received: number,
    speed: number,
    state: 'progressing' | 'interrupted' = 'progressing'
  ): void {
    this.received = received
    this.speed = speed
    this.emit('updated', {}, state)
  }
  /** What Chromium does: writes the file, then reports the end state. */
  finish(state: 'completed' | 'cancelled' | 'interrupted' = 'completed'): void {
    if (state === 'completed') {
      writeFileSync(this.savePath, `content of ${this.name}`)
      this.received = this.total
    }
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

let opened: string[]
let shown: string[]

function start(overrides: Partial<DownloadManagerOptions> = {}): DownloadManager {
  const manager = new DownloadManager({
    session: session as unknown as Session,
    pendingDirectory: pending,
    downloadDirectory: () => downloads,
    confirmKeep: (download) => {
      questions.push(download)
      return Promise.resolve(answer)
    },
    chooseSavePath: () => Promise.resolve(savePath),
    openPath: (path) => {
      opened.push(path)
      return Promise.resolve('')
    },
    showItemInFolder: (path) => {
      shown.push(path)
    },
    updateInterval: 0,
    now: () => 1_700_000_100_000,
    ...overrides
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
  opened = []
  shown = []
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
    start({
      confirmKeep: (d) => {
        questions.push(d)
        return new Promise((resolve) => (release = resolve))
      }
    })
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

describe('download list', () => {
  it('lists downloads newest first with size, speed and times', () => {
    const manager = start()
    const first = new FakeItem('a.pdf')
    const second = new FakeItem('b.zip')
    download(first)
    download(second, 'https://page.example/')
    second.progress(250, 50)
    const [newest, oldest] = manager.list()
    expect(oldest?.fileName).toBe('a.pdf')
    expect(newest).toEqual({
      id: 2,
      fileName: 'b.zip',
      source: 'files.example.com',
      status: 'progressing',
      receivedBytes: 250,
      totalBytes: 1000,
      bytesPerSecond: 50,
      startedAt: 1_700_000_000_500,
      endedAt: null,
      isProgram: false,
      canResume: false
    })
  })

  it('pushes every change to subscribers', () => {
    const manager = start()
    const pushed: number[] = []
    manager.subscribe((list) => pushed.push(list[0]?.receivedBytes ?? -1))
    const item = new FakeItem('a.pdf')
    download(item)
    item.progress(100, 10)
    item.finish()
    expect(pushed).toEqual([0, 100, 1000])
  })

  it('pushes at most once per interval, but always the latest state', () => {
    vi.useFakeTimers()
    try {
      const manager = start({ updateInterval: 500 })
      const pushed: number[] = []
      manager.subscribe((list) => pushed.push(list[0]?.receivedBytes ?? -1))
      const item = new FakeItem('a.pdf')
      download(item) // pushed at once
      item.progress(100, 10)
      item.progress(200, 10)
      item.progress(300, 10)
      expect(pushed).toEqual([0])
      vi.advanceTimersByTime(500)
      expect(pushed).toEqual([0, 300])
      manager.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('pause, resume and cancel act on running downloads only', async () => {
    const manager = start()
    const item = new FakeItem('a.pdf')
    download(item)
    expect(await manager.act('resume', 1)).toBe(false)
    expect(await manager.act('pause', 1)).toBe(true)
    expect(manager.list()[0]?.status).toBe('paused')
    expect(await manager.act('resume', 1)).toBe(true)
    expect(manager.list()[0]?.status).toBe('progressing')
    expect(await manager.act('cancel', 1)).toBe(true)
    expect(manager.list()[0]?.status).toBe('cancelled')
    expect(manager.list()[0]?.endedAt).toBe(1_700_000_100_000)
    expect(await manager.act('cancel', 1)).toBe(false)
    expect(item.calls).toEqual(['pause', 'resume', 'cancel'])
  })

  it('an interrupted download can be resumed when Chromium allows it', async () => {
    const manager = start()
    const item = new FakeItem('a.pdf')
    download(item)
    item.resumable = true
    item.progress(400, 0, 'interrupted')
    expect(manager.list()[0]).toMatchObject({ status: 'interrupted', canResume: true })
    expect(await manager.act('resume', 1)).toBe(true)
  })

  it('opens and shows only finished files that still exist, by id', async () => {
    const manager = start()
    const item = new FakeItem('a.pdf')
    download(item)
    expect(await manager.act('open', 1)).toBe(false) // not finished
    item.finish()
    expect(await manager.act('open', 1)).toBe(true)
    expect(await manager.act('show', 1)).toBe(true)
    const path = join(root, 'Downloads', 'a.pdf')
    expect(opened).toEqual([path])
    expect(shown).toEqual([path])

    rmSync(path)
    expect(await manager.act('open', 1)).toBe(false) // moved or deleted
    expect(await manager.act('open', 99)).toBe(false) // unknown id
    expect(opened).toHaveLength(1)
  })

  it('a kept program file can be opened (the user decides); a deleted one cannot', async () => {
    answer = true
    const manager = start()
    const kept = new FakeItem('setup.exe')
    download(kept)
    kept.finish()
    await vi.waitFor(() => {
      expect(manager.list()[0]?.status).toBe('completed')
    })
    expect(manager.list()[0]?.isProgram).toBe(true)
    expect(await manager.act('open', 1)).toBe(true)
    expect(opened).toEqual([join(root, 'Downloads', 'setup.exe')])

    answer = false
    const deleted = new FakeItem('other.exe')
    download(deleted)
    deleted.finish()
    await vi.waitFor(() => {
      expect(manager.list()[0]?.status).toBe('deleted')
    })
    expect(await manager.act('open', 2)).toBe(false)
  })

  it('shows "awaiting" while the Keep / Delete question is open', async () => {
    let release: (keep: boolean) => void = () => undefined
    const manager = start({ confirmKeep: () => new Promise((resolve) => (release = resolve)) })
    const item = new FakeItem('setup.exe')
    download(item)
    item.finish()
    await vi.waitFor(() => {
      expect(manager.list()[0]?.status).toBe('awaiting')
    })
    expect(await manager.act('remove', 1)).toBe(false)
    release(false)
    await vi.waitFor(() => {
      expect(manager.list()[0]?.status).toBe('deleted')
    })
  })

  it('remove and clear drop finished downloads from the list, never running ones', async () => {
    const manager = start()
    const done = new FakeItem('a.pdf')
    const running = new FakeItem('b.pdf')
    const other = new FakeItem('c.pdf')
    download(done)
    download(running)
    download(other)
    done.finish()
    other.finish()
    expect(await manager.act('remove', 2)).toBe(false)
    expect(await manager.act('remove', 1)).toBe(true)
    manager.clearFinished()
    expect(manager.list().map((d) => d.fileName)).toEqual(['b.pdf'])
    // The files themselves stay.
    expect(readdirSync(join(root, 'Downloads')).sort()).toEqual(['a.pdf', 'c.pdf'])
  })

  it(`keeps at most ${String(MAX_LISTED_DOWNLOADS)} downloads`, () => {
    const manager = start()
    for (let i = 0; i < MAX_LISTED_DOWNLOADS + 5; i++) {
      const item = new FakeItem(`f${String(i)}.pdf`)
      download(item)
      item.finish()
    }
    expect(manager.list()).toHaveLength(MAX_LISTED_DOWNLOADS)
    expect(manager.list().at(-1)?.fileName).toBe('f5.pdf')
  })
})

describe('taskbarProgress', () => {
  const entry = (
    status: DownloadEntry['status'],
    received: number,
    total: number
  ): DownloadEntry => ({
    id: 1,
    fileName: 'x',
    source: 'x',
    status,
    receivedBytes: received,
    totalBytes: total,
    bytesPerSecond: 0,
    startedAt: 0,
    endedAt: null,
    isProgram: false,
    canResume: false
  })

  it('removes the bar when nothing is running', () => {
    expect(taskbarProgress([entry('completed', 10, 10)])).toEqual({ progress: -1, mode: 'none' })
  })
  it('adds up all running downloads', () => {
    expect(taskbarProgress([entry('progressing', 25, 100), entry('paused', 75, 100)])).toEqual({
      progress: 0.5,
      mode: 'normal'
    })
  })
  it('shows paused only when everything is paused', () => {
    expect(taskbarProgress([entry('paused', 50, 100)]).mode).toBe('paused')
  })
  it('is indeterminate when a size is unknown', () => {
    expect(taskbarProgress([entry('progressing', 50, 0)]).mode).toBe('indeterminate')
  })
})

describe('download action IPC arguments', () => {
  it.each([
    [['open', 1], true],
    [['pause', 42], true],
    [['delete', 1], false],
    [['open', 0], false],
    [['open', 1.5], false],
    [['open', '1'], false],
    [['open', 'C:\\Windows\\System32\\cmd.exe'], false],
    [['open'], false],
    [['open', 1, 'extra'], false]
  ])('%j accepted: %s', (args, ok) => {
    expect(downloadActionArgs.safeParse(args).success).toBe(ok)
  })
})
