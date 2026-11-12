/** Turkish, plain-language explanation of Chromium network errors. Unit tested. */

export interface LoadErrorText {
  title: string
  hint: string
  /** Certificate problems get the red security warning page. */
  kind?: 'network' | 'certificate'
  /** Certificate errors: what exactly is wrong with it. */
  reason?: string
}

const KNOWN: Record<string, LoadErrorText> = {
  ERR_NAME_NOT_RESOLVED: {
    title: 'Bu sitenin adresi bulunamadı',
    hint: 'Adresi doğru yazdığınızdan ve internete bağlı olduğunuzdan emin olun.'
  },
  ERR_INTERNET_DISCONNECTED: {
    title: 'İnternet bağlantısı yok',
    hint: 'Ağ bağlantınızı kontrol edip tekrar deneyin.'
  },
  ERR_CONNECTION_TIMED_OUT: {
    title: 'Siteye bağlanılamadı: yanıt vermedi',
    hint: 'Site yanıt vermiyor ya da ağınız bu adrese erişimi engelliyor olabilir. Bir süre sonra tekrar deneyin.'
  },
  ERR_CONNECTION_REFUSED: {
    title: 'Site bağlantıyı reddetti',
    hint: 'Sunucu şu anda bağlantı kabul etmiyor olabilir.'
  },
  ERR_CONNECTION_RESET: {
    title: 'Bağlantı kesildi',
    hint: 'Sayfa yüklenirken bağlantı sıfırlandı. Tekrar deneyin.'
  },
  ERR_CONNECTION_CLOSED: {
    title: 'Bağlantı kapandı',
    hint: 'Sunucu bağlantıyı beklenmedik şekilde kapattı. Tekrar deneyin.'
  },
  ERR_ADDRESS_UNREACHABLE: {
    title: 'Bu adrese ulaşılamıyor',
    hint: 'Ağınız bu adrese giden bir yol bulamıyor.'
  },
  ERR_NETWORK_CHANGED: {
    title: 'Ağ bağlantısı değişti',
    hint: 'Ağ değişikliği sayfayı yarıda kesti. Tekrar deneyin.'
  },
  ERR_TOO_MANY_REDIRECTS: {
    title: 'Çok fazla yönlendirme',
    hint: 'Site sizi sürekli başka bir adrese yönlendiriyor. Çerezleri temizlemek yardımcı olabilir.'
  },
  ERR_TUNNEL_CONNECTION_FAILED: {
    title: 'Proxy üzerinden bağlanılamadı',
    hint: 'Proxy ayarlarınızı kontrol edin.'
  },
  ERR_BLOCKED_BY_CLIENT: {
    title: 'Sayfa engellendi',
    hint: 'Bu istek Teneke tarafından engellendi.'
  }
}

/**
 * Certificate problems (ERR_CERT_*, broken TLS). They are never bypassed:
 * the page is not opened and the user sees why (CLAUDE.md section 5).
 */
const CERTIFICATE_HINT =
  'Bu siteye gönderdiğin şifreler, kart bilgileri ve mesajlar başkaları tarafından görülebilir ' +
  'ya da değiştirilebilir. Teneke güvenliğin için sayfayı açmadı.'

const CERTIFICATE_REASONS: Record<string, string> = {
  ERR_CERT_DATE_INVALID:
    'Sitenin sertifikasının süresi dolmuş ya da henüz başlamamış. Bilgisayarının tarihi ve saati yanlışsa da bu uyarı çıkar.',
  ERR_CERT_COMMON_NAME_INVALID:
    'Sertifika bu adrese değil, başka bir siteye ait. Biri kendini bu site gibi gösteriyor olabilir.',
  ERR_CERT_AUTHORITY_INVALID:
    'Sertifikayı güvenilir bir kuruluş vermemiş (kendi kendine imzalanmış ya da tanınmayan bir kuruluş).',
  ERR_CERT_REVOKED: 'Sitenin sertifikası, veren kuruluş tarafından iptal edilmiş.',
  ERR_CERT_WEAK_SIGNATURE_ALGORITHM:
    'Sertifika artık güvenli sayılmayan eski bir yöntemle imzalanmış.',
  ERR_CERT_WEAK_KEY: 'Sertifikanın anahtarı artık güvenli sayılmayacak kadar zayıf.',
  ERR_CERT_INVALID: 'Sitenin sertifikası bozuk ya da okunamıyor.',
  ERR_CERT_NAME_CONSTRAINT_VIOLATION:
    'Sertifika, veren kuruluşun izin verdiği adresler dışında kullanılıyor.',
  ERR_CERT_VALIDITY_TOO_LONG: 'Sertifikanın geçerlilik süresi kurallara aykırı derecede uzun.',
  ERR_CERTIFICATE_TRANSPARENCY_REQUIRED:
    'Sertifika, herkese açık sertifika kayıtlarında bulunmuyor.',
  ERR_SSL_PROTOCOL_ERROR: 'Site güvenli bağlantıyı kurallara uygun kurmadı.',
  ERR_SSL_VERSION_OR_CIPHER_MISMATCH:
    'Site yalnızca eski ve artık güvenli olmayan şifreleme yöntemlerini destekliyor.',
  ERR_BAD_SSL_CLIENT_AUTH_CERT: 'Site bir istemci sertifikası istedi ve kabul etmedi.'
}

const CERTIFICATE_GENERIC = 'Sitenin güvenlik sertifikası doğrulanamadı.'

function isCertificateError(description: string): boolean {
  return description.startsWith('ERR_CERT_') || description in CERTIFICATE_REASONS
}

const FALLBACK: LoadErrorText = {
  title: 'Bu sayfa açılamadı',
  hint: 'Sayfa yüklenirken bir sorun oluştu. Tekrar deneyin.'
}

export function describeLoadError(description: string): LoadErrorText {
  if (isCertificateError(description)) {
    return {
      title: 'Bağlantı güvenli değil',
      hint: CERTIFICATE_HINT,
      kind: 'certificate',
      reason: CERTIFICATE_REASONS[description] ?? CERTIFICATE_GENERIC
    }
  }
  return KNOWN[description] ?? FALLBACK
}
