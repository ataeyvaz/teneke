import { describe, expect, it } from 'vitest'
import type { OnBeforeRequestListenerDetails } from 'electron'
import {
  isTrackingParam,
  trackingParamsRule,
  withoutTrackingParams
} from '../../src/main/sessions/tracking-params'
import { withGlobalPrivacyControl } from '../../src/main/sessions/client-hints'

describe('withoutTrackingParams', () => {
  it('removes tracking labels and keeps everything else as it was', () => {
    expect(
      withoutTrackingParams(
        'https://shop.example/item?id=7&utm_source=mail&utm_medium=x&q=a%20b#top'
      )
    ).toBe('https://shop.example/item?id=7&q=a%20b#top')
    expect(withoutTrackingParams('https://e.example/?fbclid=1&gclid=2&msclkid=3')).toBe(
      'https://e.example/'
    )
    // Case does not matter for the name; the other parameters keep their spelling.
    expect(withoutTrackingParams('https://e.example/p?UTM_Source=x&Keep=Y+Z')).toBe(
      'https://e.example/p?Keep=Y+Z'
    )
    // Encoded names are recognised.
    expect(withoutTrackingParams('https://e.example/?utm%5Fsource=x&a=1')).toBe(
      'https://e.example/?a=1'
    )
  })

  it('changes nothing when there is nothing to remove', () => {
    expect(withoutTrackingParams('https://e.example/?id=1&utmost=2&ref=x')).toBeNull()
    expect(withoutTrackingParams('https://e.example/')).toBeNull()
    expect(withoutTrackingParams('https://e.example/#utm_source=x')).toBeNull()
    expect(withoutTrackingParams('ftp://e.example/?utm_source=x')).toBeNull()
    expect(withoutTrackingParams('not a url')).toBeNull()
  })

  it('knows the common labels', () => {
    for (const name of ['utm_campaign', 'fbclid', 'gclid', 'igshid', 'mc_eid', '_hsenc', 'yclid']) {
      expect(isTrackingParam(name)).toBe(true)
    }
    for (const name of ['id', 'q', 'page', 'utm', 'ref', 'v'])
      expect(isTrackingParam(name)).toBe(false)
  })
})

describe('trackingParamsRule', () => {
  const details = (over: Partial<OnBeforeRequestListenerDetails>): OnBeforeRequestListenerDetails =>
    ({
      url: 'https://e.example/?utm_source=x&a=1',
      method: 'GET',
      resourceType: 'mainFrame',
      ...over
    }) as OnBeforeRequestListenerDetails

  it('redirects page loads only, while the setting is on', () => {
    let enabled = true
    const rule = trackingParamsRule(() => enabled)
    expect(rule(details({}))).toEqual({ redirectURL: 'https://e.example/?a=1' })
    expect(rule(details({ resourceType: 'script' }))).toBeNull()
    expect(rule(details({ resourceType: 'subFrame' }))).toBeNull()
    // A form's POST would lose its body in a redirect.
    expect(rule(details({ method: 'POST' }))).toBeNull()
    enabled = false
    expect(rule(details({}))).toBeNull()
  })
})

describe('withGlobalPrivacyControl', () => {
  it('adds Sec-GPC when on and never leaves a stale one', () => {
    expect(withGlobalPrivacyControl({ A: '1' }, true)).toEqual({ A: '1', 'Sec-GPC': '1' })
    expect(withGlobalPrivacyControl({ A: '1', 'sec-gpc': '1' }, false)).toEqual({ A: '1' })
    expect(withGlobalPrivacyControl({ 'sec-gpc': '0' }, true)).toEqual({ 'Sec-GPC': '1' })
  })
})
