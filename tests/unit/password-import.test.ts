import { describe, expect, it } from 'vitest'
import { importItems, parseCsv } from '../../src/main/passwords/csv-import'
import { loginOrigin, originLabel } from '../../src/main/passwords/login-origin'

describe('loginOrigin', () => {
  it('exact https origins; http only on this computer', () => {
    expect(loginOrigin('https://giris.example.com/login?x=1')).toBe('https://giris.example.com')
    expect(loginOrigin('https://example.com:8443/a')).toBe('https://example.com:8443')
    expect(loginOrigin('http://example.com/')).toBeNull()
    expect(loginOrigin('http://127.0.0.1:5000/')).toBe('http://127.0.0.1:5000')
    expect(loginOrigin('http://localhost/')).toBe('http://localhost')
    expect(loginOrigin('file:///C:/a.html')).toBeNull()
    expect(loginOrigin('app://ui/')).toBeNull()
    expect(loginOrigin('nonsense')).toBeNull()
  })

  it('labels', () => {
    expect(originLabel('https://www.example.com')).toBe('www.example.com')
    expect(originLabel('http://127.0.0.1:5000')).toBe('127.0.0.1:5000')
  })
})

describe('parseCsv', () => {
  it('reads quotes, commas, line breaks and a BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere']
    ])
  })
})

describe('importItems', () => {
  const header = 'name,url,username,password,note\n'

  it('takes https logins and skips the rest', () => {
    const parsed = importItems(
      header +
        'Ex,https://giris.example.com/login,ata,"p,1",\n' +
        'Old,http://plain.com/,a,b,\n' +
        'App,android://abc@com.app/,a,b,\n' +
        'Empty,https://e.com/,a,,\n'
    )
    expect(parsed).toEqual({
      items: [{ origin: 'https://giris.example.com', username: 'ata', password: 'p,1' }],
      skipped: 3
    })
  })

  it('refuses files that are not password exports', () => {
    expect(importItems('a,b,c\n1,2,3')).toBeNull()
    expect(importItems('')).toBeNull()
  })
})
