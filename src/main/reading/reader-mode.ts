/**
 * Reader mode with reading aloud (owner request 2026-11-17). Mozilla's
 * Readability (the code behind Firefox's reader view) finds the article; it
 * is shown in a plain, large-print view over the page, inside the page itself
 * (a closed shadow root), so nothing from the page ever reaches Teneke's own
 * interface. The article is copied element by element through an allowlist:
 * no scripts, styles, frames or forms; links and pictures only with web
 * addresses. Reading aloud uses Windows' own voices (speechSynthesis; the
 * owner's computer has "Microsoft Tolga", Turkish — measured 2026-11-17).
 *
 * Everything runs in an isolated world (Chromium keeps it apart from the
 * page's scripts; it has no extra powers). F9 or the page menu toggles it.
 */
import type { WebContents } from 'electron'
import readabilitySource from '@mozilla/readability/Readability.js?raw'

/** Ad blocker 1_000_001 ... page text 1_000_008. */
export const READER_WORLD_ID = 1_000_009

/** The view: opens, or closes when open. 'opened' | 'closed' | 'none' (no article). */
const RUNNER = String.raw`
const HOST_ID = '__teneke_reader'
if (typeof globalThis.__tenekeReaderClose === 'function') {
  globalThis.__tenekeReaderClose()
  return 'closed'
}
const toast = (text) => {
  const box = document.createElement('div')
  const shadow = box.attachShadow({ mode: 'closed' })
  const note = document.createElement('div')
  note.textContent = text
  note.setAttribute('style', 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;background:#262626;color:#f5f5f5;font:15px system-ui,sans-serif;padding:10px 16px;border-radius:10px;box-shadow:0 4px 16px #0006')
  shadow.appendChild(note)
  document.documentElement.appendChild(box)
  setTimeout(() => box.remove(), 3500)
}
let article = null
try {
  article = new Readability(document.cloneNode(true), { charThreshold: 300 }).parse()
} catch (error) {
  article = null
}
if (!article || !article.content || (article.textContent || '').trim().length < 300) {
  toast('Bu sayfada okuma modu için yeterli yazı bulunamadı.')
  return 'none'
}

const ALLOWED = new Set(['P','H1','H2','H3','H4','H5','H6','UL','OL','LI','BLOCKQUOTE','PRE','CODE','EM','STRONG','B','I','U','BR','HR','FIGURE','FIGCAPTION','IMG','A','TABLE','THEAD','TBODY','TR','TD','TH','SUP','SUB','SPAN','DIV','SECTION','ARTICLE','SMALL','MARK','DL','DT','DD'])
const DROPPED = new Set(['SCRIPT','STYLE','IFRAME','FRAME','OBJECT','EMBED','FORM','INPUT','BUTTON','SELECT','TEXTAREA','SVG','MATH','NOSCRIPT','TEMPLATE','LINK','META','VIDEO','AUDIO','CANVAS'])
const RENAME = { SECTION: 'div', ARTICLE: 'div' }
const webUrl = (value) => {
  try {
    const url = new URL(value, document.baseURI)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch (error) {
    return null
  }
}
const copy = (from, into) => {
  for (const child of from.childNodes) {
    if (child.nodeType === 3) {
      into.appendChild(document.createTextNode(child.textContent || ''))
      continue
    }
    if (child.nodeType !== 1) continue
    const tag = child.tagName.toUpperCase()
    if (DROPPED.has(tag)) continue
    if (!ALLOWED.has(tag)) {
      copy(child, into)
      continue
    }
    if (tag === 'IMG') {
      const src = webUrl(child.getAttribute('src') || '')
      if (!src) continue
      const img = document.createElement('img')
      img.src = src
      img.alt = child.getAttribute('alt') || ''
      img.loading = 'lazy'
      img.referrerPolicy = 'no-referrer'
      into.appendChild(img)
      continue
    }
    const element = document.createElement(RENAME[tag] || tag.toLowerCase())
    if (tag === 'A') {
      const href = webUrl(child.getAttribute('href') || '')
      if (href) element.setAttribute('href', href)
    }
    copy(child, element)
    into.appendChild(element)
  }
}
const parsed = new DOMParser().parseFromString(article.content, 'text/html')

const THEMES = {
  light: { bg: '#fbfaf7', fg: '#1c1c1c', soft: '#5b5b5b', link: '#1d5fbf', bar: '#efede6' },
  sepia: { bg: '#f4ecd8', fg: '#3b2f22', soft: '#6d5d4b', link: '#7a4b12', bar: '#e9dec4' },
  dark: { bg: '#1b1b1d', fg: '#e8e6e3', soft: '#a3a09b', link: '#8ab4f8', bar: '#26262a' }
}
const ORDER = ['light', 'sepia', 'dark']
const THEME_NAMES = { light: 'Açık', sepia: 'Sepya', dark: 'Koyu' }
let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
let size = 20

const host = document.createElement('div')
host.id = HOST_ID
host.dataset.words = String((article.textContent || '').trim().split(/\s+/).length)
host.setAttribute('style', 'all:initial;position:fixed;inset:0;z-index:2147483647;overflow:auto;display:block')
// Sitelerde karanlık mod turns the whole page around: turn the view back.
if ((getComputedStyle(document.documentElement).filter || '').includes('invert')) {
  host.style.filter = 'invert(1) hue-rotate(180deg)'
}
const root = host.attachShadow({ mode: 'closed' })
const style = document.createElement('style')
root.appendChild(style)
const paint = () => {
  const t = THEMES[theme]
  style.textContent =
    ':host{all:initial}' +
    '.page{min-height:100%;background:' + t.bg + ';color:' + t.fg + ';font-family:Georgia,"Times New Roman",serif;font-size:' + size + 'px;line-height:1.65}' +
    '.bar{position:sticky;top:0;display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px;background:' + t.bar + ';font:14px system-ui,sans-serif}' +
    '.bar button{font:inherit;color:' + t.fg + ';background:transparent;border:1px solid ' + t.soft + ';border-radius:8px;padding:4px 10px;cursor:pointer}' +
    '.bar button:hover{background:' + t.bg + '}' +
    'main{max-width:42em;margin:0 auto;padding:24px 20px 80px}' +
    'h1.title{font-size:1.7em;line-height:1.25;margin:0.4em 0}' +
    '.meta{color:' + t.soft + ';font:0.8em system-ui,sans-serif;margin-bottom:1.5em}' +
    'a{color:' + t.link + '}' +
    'img{max-width:100%;height:auto;display:block;margin:1em auto}' +
    'figcaption{color:' + t.soft + ';font-size:0.8em;text-align:center}' +
    'pre{white-space:pre-wrap;font-size:0.8em}' +
    'blockquote{border-left:3px solid ' + t.soft + ';margin:1em 0;padding-left:1em;color:' + t.soft + '}' +
    'table{border-collapse:collapse;font-size:0.85em}td,th{border:1px solid ' + t.soft + ';padding:4px 6px}'
}
paint()
const page = document.createElement('div')
page.className = 'page'
const bar = document.createElement('div')
bar.className = 'bar'
const button = (label, title, onClick) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.title = title
  b.addEventListener('click', onClick)
  bar.appendChild(b)
  return b
}

// Reading aloud: sentences queued in Windows' voice for the article's language.
const speech = window.speechSynthesis
let speaking = false
const lang = (article.lang || document.documentElement.lang || 'tr').toLowerCase().slice(0, 2)
const voiceFor = () => {
  const voices = speech.getVoices()
  return voices.find((v) => v.lang.toLowerCase().startsWith(lang)) || voices.find((v) => v.lang.toLowerCase().startsWith('tr')) || voices[0] || null
}
const sentences = () => {
  const text = ((article.title || '') + '. ' + (article.textContent || '')).replace(/\s+/g, ' ').trim()
  const parts = text.match(/[^.!?…]+[.!?…]*/g) || [text]
  const out = []
  for (const part of parts) {
    let rest = part.trim()
    while (rest.length > 220) {
      const cut = rest.lastIndexOf(' ', 220)
      out.push(rest.slice(0, cut > 50 ? cut : 220))
      rest = rest.slice(cut > 50 ? cut : 220).trim()
    }
    if (rest) out.push(rest)
  }
  return out
}
let rate = 1
const stopSpeaking = () => {
  speaking = false
  speech.cancel()
  speakButton.textContent = '▶ Sesli oku'
}
const speakButton = button('▶ Sesli oku', 'Yazıyı Windows’un sesiyle oku', () => {
  if (speaking) {
    stopSpeaking()
    return
  }
  speaking = true
  speakButton.textContent = '■ Durdur'
  const voice = voiceFor()
  const queue = sentences()
  queue.forEach((sentence, index) => {
    const utterance = new SpeechSynthesisUtterance(sentence)
    if (voice) utterance.voice = voice
    utterance.lang = voice ? voice.lang : lang
    utterance.rate = rate
    if (index === queue.length - 1) utterance.onend = () => stopSpeaking()
    speech.speak(utterance)
  })
})
const rateButton = button('Hız 1×', 'Okuma hızı', () => {
  rate = rate >= 1.5 ? 0.8 : Math.round((rate + 0.25) * 100) / 100
  rateButton.textContent = 'Hız ' + rate + '×'
  if (speaking) {
    stopSpeaking()
    speakButton.click()
  }
})
button('A−', 'Yazıyı küçült', () => {
  size = Math.max(14, size - 2)
  paint()
})
button('A+', 'Yazıyı büyüt', () => {
  size = Math.min(34, size + 2)
  paint()
})
const themeButton = button('Tema: ' + THEME_NAMES[theme], 'Açık, sepya ya da koyu', () => {
  theme = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]
  themeButton.textContent = 'Tema: ' + THEME_NAMES[theme]
  paint()
})
button('✕ Kapat (Esc)', 'Okuma modunu kapat', () => close())

const main = document.createElement('main')
const title = document.createElement('h1')
title.className = 'title'
title.textContent = article.title || document.title
main.appendChild(title)
const meta = [article.byline, article.siteName].filter(Boolean).join(' · ')
if (meta) {
  const line = document.createElement('div')
  line.className = 'meta'
  line.textContent = meta
  main.appendChild(line)
}
copy(parsed.body, main)
page.appendChild(bar)
page.appendChild(main)
root.appendChild(page)

const previousOverflow = document.documentElement.style.overflow
const onKey = (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}
const close = () => {
  stopSpeaking()
  host.remove()
  document.documentElement.style.overflow = previousOverflow
  document.removeEventListener('keydown', onKey, true)
  globalThis.__tenekeReaderClose = undefined
}
globalThis.__tenekeReaderClose = close
document.addEventListener('keydown', onKey, true)
document.documentElement.style.overflow = 'hidden'
document.documentElement.appendChild(host)
host.tabIndex = -1
host.focus()
return 'opened'
`

/** Readability (Mozilla) + the view, as one script. */
export const READER_SCRIPT = `(() => {\n${readabilitySource}\n${RUNNER}\n})()`

export type ReaderResult = 'opened' | 'closed' | 'none'

/** Opens or closes reader mode on a web page; the answer is checked (untrusted). */
export async function toggleReader(
  contents: Pick<WebContents, 'isDestroyed' | 'getURL' | 'executeJavaScriptInIsolatedWorld'>
): Promise<ReaderResult | null> {
  if (contents.isDestroyed() || !/^https?:/i.test(contents.getURL())) return null
  try {
    const result: unknown = await contents.executeJavaScriptInIsolatedWorld(READER_WORLD_ID, [
      { code: READER_SCRIPT }
    ])
    return result === 'opened' || result === 'closed' || result === 'none' ? result : null
  } catch (error) {
    console.warn('[reader] Reader mode failed:', error instanceof Error ? error.name : 'unknown')
    return null
  }
}
