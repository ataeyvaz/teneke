import type { OnBeforeRequestListenerDetails } from 'electron'
import { describe, expect, it } from 'vitest'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { googleAiRule } from '../../src/main/sessions/google-ai'
import { HttpsUpgrader, isLocalHost, upgradeTarget } from '../../src/main/sessions/https-upgrade'
import { RequestPipeline } from '../../src/main/sessions/request-pipeline'

function request(
  url: string,
  resourceType = 'mainFrame',
  webContentsId = 7
): OnBeforeRequestListenerDetails {
  return {
    id: 1,
    url,
    method: 'GET',
    resourceType,
    webContentsId,
    timestamp: 0,
    referrer: '',
    uploadData: []
  } as unknown as OnBeforeRequestListenerDetails
}

describe('upgradeTarget', () => {
  it.each([
    ['http://example.com/', 'https://example.com/'],
    ['http://www.example.org/a?b=1#c', 'https://www.example.org/a?b=1#c'],
    ['http://Sub.Example.COM/x', 'https://sub.example.com/x']
  ])('%s → %s', (input, expected) => {
    expect(upgradeTarget(input, new Set())).toBe(expected)
  })

  it.each([
    ['already https', 'https://example.com/'],
    ['explicit port', 'http://example.com:8080/'],
    ['IPv4 address', 'http://192.168.1.1/'],
    ['IPv6 address', 'http://[::1]/'],
    ['single-word name', 'http://router/'],
    ['localhost', 'http://localhost/'],
    ['.local', 'http://printer.local/'],
    ['.home.arpa', 'http://nas.home.arpa/'],
    ['not a web address', 'ftp://example.com/'],
    ['garbage', 'not a url']
  ])('leaves %s alone', (_label, input) => {
    expect(upgradeTarget(input, new Set())).toBeNull()
  })

  it('leaves hosts the user allowed over HTTP alone', () => {
    expect(upgradeTarget('http://old.example.com/', new Set(['old.example.com']))).toBeNull()
  })

  it('isLocalHost', () => {
    expect(isLocalHost('example.com')).toBe(false)
    expect(isLocalHost('10.0.0.1')).toBe(true)
    expect(isLocalHost('dev.localhost')).toBe(true)
  })
})

describe('HttpsUpgrader', () => {
  it('upgrades page loads only, and only while the setting is on', () => {
    let on = true
    const upgrader = new HttpsUpgrader(() => on)
    expect(upgrader.rule(request('http://example.com/'))).toEqual({
      redirectURL: 'https://example.com/'
    })
    expect(upgrader.rule(request('http://example.com/img.png', 'image'))).toBeNull()
    on = false
    expect(upgrader.rule(request('http://example.com/'))).toBeNull()
  })

  it('offers the http:// address after a failed upgrade of that tab only', () => {
    const upgrader = new HttpsUpgrader(() => true)
    upgrader.rule(request('http://nohttps.com/page'))
    expect(upgrader.fallbackFor(7, 'https://nohttps.com/page')).toBe('http://nohttps.com/page')
    expect(upgrader.fallbackFor(8, 'https://nohttps.com/page')).toBeNull()
    expect(upgrader.fallbackFor(7, 'https://other.com/')).toBeNull()
  })

  it('a successful HTTPS load clears the pending upgrade', () => {
    const upgrader = new HttpsUpgrader(() => true)
    upgrader.rule(request('http://good.com/'))
    upgrader.observer.onCompleted?.({
      url: 'https://good.com/',
      resourceType: 'mainFrame',
      webContentsId: 7
    } as never)
    expect(upgrader.fallbackFor(7, 'https://good.com/')).toBeNull()
  })

  it('stops an https → http redirect loop and offers the warning', () => {
    const upgrader = new HttpsUpgrader(() => true)
    upgrader.rule(request('http://loop.com/'))
    upgrader.observer.onBeforeRedirect?.({
      url: 'https://loop.com/',
      redirectURL: 'http://loop.com/',
      resourceType: 'mainFrame',
      webContentsId: 7
    } as never)
    expect(upgrader.rule(request('http://loop.com/'))).toEqual({ cancel: true })
    expect(upgrader.fallbackFor(7, 'http://loop.com/')).toBe('http://loop.com/')
  })

  it('"continue over HTTP" allows that site until the browser closes', () => {
    const upgrader = new HttpsUpgrader(() => true)
    upgrader.rule(request('http://nohttps.com/a'))
    upgrader.allowHttp(7, 'http://nohttps.com/a')
    expect(upgrader.rule(request('http://nohttps.com/b'))).toBeNull()
    expect(upgrader.rule(request('http://other.com/'))).toEqual({
      redirectURL: 'https://other.com/'
    })
    expect(upgrader.fallbackFor(7, 'https://nohttps.com/a')).toBeNull()
  })

  it('httpsOnly setting is a boolean', () => {
    expect(parseSetting('httpsOnly', false).ok).toBe(true)
    expect(parseSetting('httpsOnly', 'yes').ok).toBe(false)
  })
})

describe('RequestPipeline', () => {
  it('the first rule that decides wins; later rules are skipped', () => {
    const pipeline = new RequestPipeline()
    const seen: string[] = []
    pipeline.addBeforeRequest('block', (d) => {
      seen.push('block')
      return d.url.includes('ads') ? { cancel: true } : null
    })
    pipeline.addBeforeRequest(
      'google-ai',
      googleAiRule(() => true)
    )
    pipeline.addBeforeRequest('last', () => {
      seen.push('last')
      return null
    })
    expect(pipeline.decideBeforeRequest(request('https://ads.example/x.js', 'script'))).toEqual({
      cancel: true
    })
    expect(seen).toEqual(['block'])
    expect(pipeline.decideBeforeRequest(request('https://www.google.com/search?q=a'))).toEqual({
      redirectURL: 'https://www.google.com/search?q=a&udm=14'
    })
    expect(pipeline.decideBeforeRequest(request('https://example.com/'))).toBeNull()
  })

  it('a failing rule is logged and skipped, never stops the request', () => {
    const pipeline = new RequestPipeline()
    pipeline.addBeforeRequest('broken', () => {
      throw new Error('boom')
    })
    pipeline.addBeforeRequest('upgrade', () => ({ redirectURL: 'https://x.com/' }))
    expect(pipeline.decideBeforeRequest(request('http://x.com/'))).toEqual({
      redirectURL: 'https://x.com/'
    })
  })

  it('header rules see the headers of the previous rule', () => {
    const pipeline = new RequestPipeline()
    pipeline.addHeadersReceived('a', (_d, headers) => ({
      responseHeaders: { ...headers, 'x-a': ['1'] }
    }))
    pipeline.addHeadersReceived('b', (_d, headers) =>
      headers['x-a'] ? { responseHeaders: { ...headers, 'x-b': '2' } } : null
    )
    const result = pipeline.decideHeadersReceived({
      responseHeaders: { 'content-type': ['text/html'] }
    } as never)
    expect(result).toEqual({
      responseHeaders: { 'content-type': ['text/html'], 'x-a': ['1'], 'x-b': ['2'] }
    })
  })
})
