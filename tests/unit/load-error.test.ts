import { describe, expect, it } from 'vitest'
import { describeLoadError } from '../../src/renderer/src/lib/load-error'

describe('describeLoadError', () => {
  it('explains well-known network errors in plain Turkish', () => {
    expect(describeLoadError('ERR_NAME_NOT_RESOLVED').title).toContain('adresi bulunamadı')
    expect(describeLoadError('ERR_CONNECTION_TIMED_OUT').title).toContain('yanıt vermedi')
    expect(describeLoadError('ERR_INTERNET_DISCONNECTED').title).toContain('İnternet')
  })

  it('treats certificate errors as a security problem', () => {
    for (const name of [
      'ERR_CERT_DATE_INVALID',
      'ERR_CERT_AUTHORITY_INVALID',
      'ERR_CERT_SOMETHING_NEW',
      'ERR_SSL_PROTOCOL_ERROR',
      'ERR_SSL_VERSION_OR_CIPHER_MISMATCH'
    ]) {
      const text = describeLoadError(name)
      expect(text.title).toBe('Bağlantı güvenli değil')
      expect(text.kind).toBe('certificate')
      expect(text.reason).toBeTruthy()
    }
  })

  it('says exactly what is wrong with the certificate', () => {
    expect(describeLoadError('ERR_CERT_DATE_INVALID').reason).toContain('süresi dolmuş')
    expect(describeLoadError('ERR_CERT_DATE_INVALID').reason).toContain('saati')
    expect(describeLoadError('ERR_CERT_COMMON_NAME_INVALID').reason).toContain('başka bir siteye')
    expect(describeLoadError('ERR_CERT_AUTHORITY_INVALID').reason).toContain('güvenilir')
    expect(describeLoadError('ERR_CERT_REVOKED').reason).toContain('iptal')
    expect(describeLoadError('ERR_CERT_SOMETHING_NEW').reason).toBe(
      'Sitenin güvenlik sertifikası doğrulanamadı.'
    )
  })

  it('ordinary network errors are not security warnings', () => {
    expect(describeLoadError('ERR_CONNECTION_REFUSED').kind).toBeUndefined()
  })

  it('falls back to a generic message for unknown errors', () => {
    expect(describeLoadError('ERR_SOMETHING_NEW').title).toBe('Bu sayfa açılamadı')
    expect(describeLoadError('').title).toBe('Bu sayfa açılamadı')
  })
})
