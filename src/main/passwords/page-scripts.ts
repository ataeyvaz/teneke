/**
 * The few lines run in website pages for the password manager, always in
 * their own isolated world (Chromium keeps it apart from the page's scripts;
 * it has no extra powers). Main frame only. Answers are untrusted data and
 * checked by the parse functions below.
 *
 * Only visible fields are read or filled: a hidden form cannot collect a
 * saved password. Filling sets the value directly (no key presses, so
 * nothing for a key logger) and never sends the form.
 */
import { MAX_SITE_PASSWORD_LENGTH, MAX_USERNAME_LENGTH } from '@shared/passwords'

/** Ad blocker 1_000_001, translation 1_000_002, login check 1_000_003, icons 1_000_004, dark pages 1_000_005. */
export const PASSWORDS_WORLD_ID = 1_000_006

const HELPERS = `
  const visible = (el) => {
    if (!el || el.disabled) return false
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const passwords = () => [...document.querySelectorAll('input[type="password"]')].filter(visible)
  const userTypes = ['text', 'email', 'tel']
  const userFieldBefore = (field) => {
    const inputs = [...(field.form || document).querySelectorAll('input')]
    for (let i = inputs.indexOf(field) - 1; i >= 0; i--) {
      const e = inputs[i]
      if (userTypes.includes(e.type) && visible(e)) return e
    }
    return null
  }
  const loneUserField = () => [...document.querySelectorAll('input')].find(
    (e) => userTypes.includes(e.type) && visible(e) &&
      (e.type === 'email' || /username|email/i.test(e.autocomplete || '') || /user|mail|login|kullan|e-?posta/i.test((e.name || '') + ' ' + (e.id || '')))
  ) || null
`

/**
 * After a click / Enter: the filled-in login, or the user name typed on the
 * first step of a two-step login (Google, Microsoft), or null.
 */
export const READ_LOGIN = `(() => {${HELPERS}
  const fields = passwords().filter((e) => e.value !== '')
  if (fields.length > 0) {
    // A "change password" form has old, new and repeat: the last is the new one.
    const last = fields[fields.length - 1]
    const user = userFieldBefore(fields[0])
    return { username: user ? user.value : '', password: last.value }
  }
  const lone = loneUserField()
  return lone && lone.value !== '' ? { username: lone.value } : null
})()`

/** Whether the page shows a login field (a password box, or the user name step). */
export const HAS_LOGIN_FIELD = `(() => {${HELPERS}
  return passwords().filter((e) => e.autocomplete !== 'new-password').length > 0 || loneUserField() !== null
})()`

/**
 * Fills a login into the visible fields that are still empty; 'filled' or
 * 'none'. The page's own origin is checked inside the page: if it moved to
 * another site while the script was on its way, nothing is filled.
 */
export function fillScript(origin: string, username: string, password: string): string {
  return `((origin, username, password) => {
  if (location.origin !== origin) return 'none'
${HELPERS}
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const field = passwords().find((e) => e.autocomplete !== 'new-password' && !e.readOnly)
  let filled = false
  const user = field ? userFieldBefore(field) : loneUserField()
  if (user && !user.readOnly && user.value === '' && username !== '') { set(user, username); filled = true }
  if (field && field.value === '') { set(field, password); filled = true }
  return filled ? 'filled' : 'none'
})(${JSON.stringify(origin)}, ${JSON.stringify(username)}, ${JSON.stringify(password)})`
}

export type ReadLogin =
  { kind: 'login'; username: string; password: string } | { kind: 'username'; username: string }

/** The page's answer to READ_LOGIN, checked; null for anything else. */
export function parseReadLogin(raw: unknown): ReadLogin | null {
  if (typeof raw !== 'object' || raw === null) return null
  const value = raw as { username?: unknown; password?: unknown }
  if (typeof value.username !== 'string' || value.username.length > MAX_USERNAME_LENGTH) {
    return null
  }
  if (value.password === undefined) {
    return value.username === '' ? null : { kind: 'username', username: value.username }
  }
  if (
    typeof value.password !== 'string' ||
    value.password === '' ||
    value.password.length > MAX_SITE_PASSWORD_LENGTH
  ) {
    return null
  }
  return { kind: 'login', username: value.username, password: value.password }
}
