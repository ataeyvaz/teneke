import { describe, expect, it } from 'vitest'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { hostResolverOptions, secureDnsTestTemplate } from '../../src/main/sessions/secure-dns'

describe('hostResolverOptions', () => {
  it('automatic and off are passed through', () => {
    expect(hostResolverOptions('automatic')).toEqual({ secureDnsMode: 'automatic' })
    expect(hostResolverOptions('off')).toEqual({ secureDnsMode: 'off' })
  })

  it('a provider means encrypted-only through that provider', () => {
    expect(hostResolverOptions('cloudflare')).toEqual({
      secureDnsMode: 'secure',
      secureDnsServers: ['https://cloudflare-dns.com/dns-query']
    })
    expect(hostResolverOptions('quad9').secureDnsServers).toEqual([
      'https://dns.quad9.net/dns-query'
    ])
    expect(hostResolverOptions('google', 'https://127.0.0.1:1234/q').secureDnsServers).toEqual([
      'https://127.0.0.1:1234/q'
    ])
  })
})

describe('secureDnsTestTemplate', () => {
  const env = { TENEKE_E2E_DOH_TEMPLATE: 'https://127.0.0.1:5/dns-query' }
  it('is only honoured in unpackaged runs and only for https', () => {
    expect(secureDnsTestTemplate(false, env)).toBe('https://127.0.0.1:5/dns-query')
    expect(secureDnsTestTemplate(true, env)).toBeNull()
    expect(secureDnsTestTemplate(false, {})).toBeNull()
    expect(secureDnsTestTemplate(false, { TENEKE_E2E_DOH_TEMPLATE: 'http://x/q' })).toBeNull()
    expect(secureDnsTestTemplate(false, { TENEKE_E2E_DOH_TEMPLATE: 'nonsense' })).toBeNull()
  })
})

describe('secureDns setting', () => {
  it.each(['automatic', 'off', 'cloudflare', 'quad9', 'google'])('accepts %s', (value) => {
    expect(parseSetting('secureDns', value).ok).toBe(true)
  })
  it.each(['secure', 'https://evil.example/dns-query', '', null, 1])('rejects %j', (value) => {
    expect(parseSetting('secureDns', value).ok).toBe(false)
  })
})
