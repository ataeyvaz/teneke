/**
 * Scripts that read and change a page for translation. They run in an
 * isolated world (Chromium keeps it apart from the page's own scripts; it has
 * no extra powers). Everything they return is untrusted page data.
 *
 * Safety of the write side: the translation (HTML from the engine, derived
 * from page text) is parsed with DOMParser into an inert document (no
 * scripts, no loading) and only its TEXT is put into the page. Formatting is
 * kept by moving the page's own inline elements (links, bold...) back into
 * place, matched by the numbered marker we gave them. No parsed element or
 * attribute ever reaches the page.
 */

/** Separate from the ad blocker's world (1000001). */
export const TRANSLATION_WORLD_ID = 1_000_002

/** Language hints: the `lang` attribute and the start of the visible text. */
export const DETECT_SCRIPT = `({
  lang: document.documentElement.lang || '',
  text: document.body ? document.body.innerText.slice(0, 4000) : ''
})`

/** Limits for one page (also bounded again in the main process). */
export const MAX_PAGE_ITEMS = 3000
export const MAX_PAGE_CHARS = 400_000

/**
 * Collects the page's text as HTML fragments (one per paragraph-like block,
 * visible part first) and remembers where each came from. Returns the
 * fragments; `token` ties later apply calls to this collection.
 */
export function collectScript(token: number): string {
  return `((token) => {
  const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','TEXTAREA','INPUT','SELECT','OPTION','CODE','PRE','SVG','MATH','CANVAS','IFRAME','OBJECT','TEMPLATE','KBD','SAMP','VAR','HEAD']);
  const INLINE = new Set(['A','ABBR','B','BDI','BDO','BR','CITE','DFN','EM','FONT','I','LABEL','MARK','Q','S','SMALL','SPAN','STRONG','SUB','SUP','TIME','U','WBR']);
  const letters = /\\p{L}/u;
  const skipped = (el) => SKIP.has(el.tagName) || el.getAttribute('translate') === 'no' ||
    el.classList.contains('notranslate') || el.isContentEditable || el.hidden;
  const inlineOnly = (el) => INLINE.has(el.tagName) && !skipped(el) && [...el.children].every(inlineOnly);
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const items = [];
  let chars = 0;
  const add = (item) => {
    if (items.length >= ${String(MAX_PAGE_ITEMS)} || chars + item.source.length > ${String(MAX_PAGE_CHARS)}) return;
    chars += item.source.length;
    items.push(item);
  };
  const serialize = (el, inlines) => {
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 3) out += esc(node.data);
      else if (node.nodeType === 1 && inlineOnly(node)) {
        const index = inlines.push(node) - 1;
        const tag = node.tagName.toLowerCase();
        out += tag === 'br' || tag === 'wbr'
          ? '<' + tag + ' data-t="' + index + '">'
          : '<' + tag + ' data-t="' + index + '">' + serialize(node, inlines) + '</' + tag + '>';
      }
    }
    return out;
  };
  const block = (el) => {
    if (!letters.test(el.textContent)) return;
    const inlines = [];
    add({ kind: 'block', el, inlines, source: serialize(el, inlines) });
  };
  const visit = (el) => {
    if (skipped(el)) return;
    const children = [...el.childNodes];
    if (children.every((node) => node.nodeType !== 1 || inlineOnly(node))) return block(el);
    for (const node of children) {
      if (node.nodeType === 3) {
        if (letters.test(node.data)) add({ kind: 'text', node, source: esc(node.data) });
      } else if (node.nodeType === 1) {
        if (inlineOnly(node)) block(node);
        else visit(node);
      }
    }
  };
  if (document.body) visit(document.body);
  const height = window.innerHeight;
  const top = (item) => {
    const el = item.kind === 'text' ? item.node.parentElement : item.el;
    return el ? el.getBoundingClientRect().top : Infinity;
  };
  const near = (item) => { const t = top(item); return t > -height && t < height * 1.5 ? 0 : 1; };
  const ordered = items.map((item, index) => ({ item, index, near: near(item) }))
    .sort((a, b) => a.near - b.near || a.index - b.index)
    .map((entry) => entry.item);
  window.__tenekeTranslation = { token, items: ordered };
  return ordered.map((item) => item.source);
})(${String(token)})`
}

/** Puts translations for items [start, start + texts.length) into the page. */
export function applyScript(token: number, start: number, texts: readonly string[]): string {
  const payload = JSON.stringify({ token, start, texts })
  return `((payload) => {
  const state = window.__tenekeTranslation;
  if (!state || state.token !== payload.token) return false;
  const parser = new DOMParser();
  payload.texts.forEach((html, offset) => {
    const item = state.items[payload.start + offset];
    if (!item || item.done || typeof html !== 'string') return;
    const parsed = parser.parseFromString('<!doctype html><body>' + html, 'text/html').body;
    if (item.kind === 'text') {
      item.original = item.node.data;
      item.node.data = parsed.textContent;
      item.done = true;
      return;
    }
    const saved = new Map();
    saved.set(item.el, [...item.el.childNodes]);
    for (const el of item.inlines) saved.set(el, [...el.childNodes]);
    const used = new Set();
    const build = (source, target) => {
      for (const node of [...source.childNodes]) {
        if (node.nodeType === 3) target.append(node.data);
        else if (node.nodeType === 1) {
          const own = item.inlines[Number(node.getAttribute('data-t'))];
          if (own && !used.has(own) && own.tagName === node.tagName) {
            used.add(own);
            own.replaceChildren();
            build(node, own);
            target.append(own);
          } else build(node, target);
        }
      }
    };
    const fresh = document.createDocumentFragment();
    build(parsed, fresh);
    item.el.replaceChildren(fresh);
    item.saved = saved;
    item.done = true;
  });
  return true;
})(${payload})`
}

/** Puts every translated part of the page back as it was. */
export const RESTORE_SCRIPT = `(() => {
  const state = window.__tenekeTranslation;
  if (!state) return false;
  for (const item of state.items) {
    if (!item.done) continue;
    if (item.kind === 'text') item.node.data = item.original;
    else for (const [el, children] of item.saved) el.replaceChildren(...children);
  }
  window.__tenekeTranslation = null;
  return true;
})()`
