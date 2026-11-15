import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OnBeforeRequestListenerDetails } from 'electron'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import {
  buildIndex,
  fingerprint,
  hostKey,
  indexFromBytes,
  indexHas,
  indexToBytes,
  parseDomainList
} from '../../src/main/safety/threat-index'
import { SafeBrowsing, THREAT_LISTS, type FetchedList } from '../../src/main/safety/SafeBrowsing'

describe('threat index', () => {
  it('compares host names without case, trailing dot or "www."', () => {
    expect(hostKey('WWW.Evil.Example.')).toBe('evil.example')
    expect(fingerprint('www.evil.example')).toBe(fingerprint('evil.example'))
    expect(fingerprint('evil.example')).not.toBe(fingerprint('evil.example.com'))
  })

  it('reads domain lists: comments, hosts-file lines, junk skipped', () => {
    const list = [
      '# Title: test',
      '! adblock comment',
      '',
      'Phish.Example',
      '0.0.0.0 malware.example',
      '127.0.0.1 www.other.example',
      'not a host',
      'http://with-scheme.example/',
      'nodot',
      `${'a'.repeat(64)}.example`
    ].join('\n')
    expect(parseDomainList(list)).toEqual(['phish.example', 'malware.example', 'other.example'])
  })

  it('finds what is listed and nothing else', () => {
    const index = buildIndex(['b.example', 'a.example', 'b.example'].map(fingerprint))
    expect(index).toHaveLength(2)
    expect(indexHas(index, fingerprint('a.example'))).toBe(true)
    expect(indexHas(index, fingerprint('www.b.example'))).toBe(true)
    expect(indexHas(index, fingerprint('c.example'))).toBe(false)
    expect(indexHas(buildIndex([]), fingerprint('a.example'))).toBe(false)
  })

  it('saves and reads back; damaged bytes are refused', () => {
    const index = buildIndex(['a.example', 'b.example', 'c.example'].map(fingerprint))
    expect(indexFromBytes(indexToBytes(index))).toEqual(index)
    expect(indexFromBytes(Buffer.alloc(7))).toBeNull()
    // Not sorted: not something Teneke wrote.
    const reversed = Buffer.concat([
      indexToBytes(index).subarray(8),
      indexToBytes(index).subarray(0, 8)
    ])
    expect(indexFromBytes(reversed)).toBeNull()
  })
})

describe('SafeBrowsing', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const request = (
    url: string,
    resourceType = 'mainFrame',
    webContentsId = 7
  ): OnBeforeRequestListenerDetails =>
    ({ url, resourceType, webContentsId }) as unknown as OnBeforeRequestListenerDetails

  /** A list of `extra` filler names plus the given ones (lists under 100 names are refused). */
  const listText = (names: string[], extra = 150): string =>
    [...names, ...Array.from({ length: extra }, (_v, i) => `filler-${String(i)}.example`)].join(
      '\n'
    )

  function setup(enabled = true): {
    safety: SafeBrowsing
    dir: string
    fetchList: ReturnType<typeof vi.fn<(url: string, etag: string | null) => Promise<FetchedList>>>
    on: { value: boolean }
  } {
    const dir = mkdtempSync(join(tmpdir(), 'teneke-safety-'))
    dirs.push(dir)
    const on = { value: enabled }
    const fetchList = vi.fn<(url: string, etag: string | null) => Promise<FetchedList>>()
    const safety = new SafeBrowsing({
      enabled: () => on.value,
      directory: dir,
      fetchList,
      now: () => 5000
    })
    return { safety, dir, fetchList, on }
  }

  it('stops a listed page, remembers why, and lets it through after "devam et"', async () => {
    const { safety } = setup()
    await safety.start(
      JSON.stringify({ phishing: ['phish.example'], malware: ['malware.example'] })
    )
    expect(safety.rule(request('https://www.phish.example/login'))).toEqual({ cancel: true })
    expect(safety.threatFor(7, 'https://www.phish.example/login')).toBe('phishing')
    expect(safety.threatFor(7, 'https://other.example/')).toBeNull()
    expect(safety.threatFor(8, 'https://www.phish.example/login')).toBeNull()

    expect(safety.rule(request('http://malware.example/x.exe'))).toEqual({ cancel: true })
    expect(safety.threatFor(7, 'http://malware.example/x.exe')).toBe('malware')

    safety.allow('https://www.phish.example/login')
    expect(safety.rule(request('https://www.phish.example/other'))).toBeNull()
    safety.forget(7)
    expect(safety.threatFor(7, 'http://malware.example/x.exe')).toBeNull()
  })

  it('stops requests from inside pages silently; leaves other sites and other schemes alone', async () => {
    const { safety } = setup()
    await safety.start(JSON.stringify({ malware: ['malware.example'] }))
    expect(safety.rule(request('https://malware.example/a.js', 'script', 3))).toEqual({
      cancel: true
    })
    expect(safety.threatFor(3, 'https://malware.example/a.js')).toBeNull()
    expect(safety.rule(request('https://fine.example/'))).toBeNull()
    expect(safety.rule(request('app://ui/index.html'))).toBeNull()
  })

  it('checks nothing when the setting is off', async () => {
    const { safety, on } = setup()
    await safety.start(JSON.stringify({ phishing: ['phish.example'] }))
    on.value = false
    expect(safety.rule(request('https://phish.example/'))).toBeNull()
  })

  it('downloads the lists, keeps them on disk and reads them back next time', async () => {
    const { safety, dir, fetchList } = setup()
    fetchList.mockImplementation((url) =>
      Promise.resolve({
        status: 200,
        text: listText([url.includes('urlhaus') ? 'malware.example' : 'phish.example']),
        etag: '"v1"'
      })
    )
    await safety.refresh()
    expect(safety.threatOf('phish.example')).toBe('phishing')
    expect(safety.threatOf('malware.example')).toBe('malware')
    expect(readdirSync(dir).sort()).toEqual([
      'malware.bin',
      'malware.json',
      'phishing.bin',
      'phishing.json'
    ])

    const again = new SafeBrowsing({ enabled: () => true, directory: dir, fetchList: vi.fn() })
    await again.start(undefined)
    again.stop()
    expect(again.threatOf('phish.example')).toBe('phishing')
    expect(again.sizes()).toEqual({ phishing: 151, malware: 151 })
  })

  it('asks with the saved ETag; "unchanged" keeps the list; a broken answer is not used', async () => {
    const { safety, fetchList } = setup()
    fetchList.mockResolvedValue({ status: 200, text: listText(['phish.example']), etag: '"v1"' })
    await safety.refresh()
    fetchList.mockReset()
    fetchList.mockResolvedValue({ status: 304, text: '', etag: '"v1"' })
    await safety.refresh()
    expect(fetchList).toHaveBeenCalledWith(THREAT_LISTS[0]?.urls[0], '"v1"')
    expect(safety.threatOf('phish.example')).toBe('phishing')

    // An error page with a few lines (or nothing) never replaces a good list.
    fetchList.mockReset()
    fetchList.mockResolvedValue({ status: 200, text: '<html>busy</html>\nx.example', etag: null })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await safety.refresh()
    warn.mockRestore()
    expect(safety.threatOf('phish.example')).toBe('phishing')
  })

  it('tries the second address when the first one fails', async () => {
    const { safety, fetchList } = setup()
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    fetchList.mockImplementation((url) =>
      url === THREAT_LISTS[0]?.urls[0]
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ status: 200, text: listText(['phish.example']), etag: null })
    )
    await safety.refresh()
    info.mockRestore()
    expect(safety.threatOf('phish.example')).toBe('phishing')
    expect(fetchList).toHaveBeenCalledWith(THREAT_LISTS[0]?.urls[1], null)
  })

  it('a damaged saved list is not trusted', async () => {
    const { dir } = setup()
    writeFileSync(join(dir, 'phishing.bin'), Buffer.alloc(13))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const safety = new SafeBrowsing({ enabled: () => true, directory: dir, fetchList: vi.fn() })
    await safety.start(undefined)
    safety.stop()
    warn.mockRestore()
    expect(safety.sizes().phishing).toBe(0)
  })

  it('is on by default; no OpenPhish-based list is used (its terms forbid it)', () => {
    expect(DEFAULT_SETTINGS.safeBrowsing).toBe(true)
    for (const list of THREAT_LISTS) {
      for (const url of list.urls) expect(url).not.toMatch(/openphish|phishing-filter/i)
    }
  })
})
