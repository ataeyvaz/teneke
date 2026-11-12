import { describe, expect, it } from 'vitest'
import { isActivatingInput, PopupGate, USER_ACTIVATION_MS } from '../../src/main/tabs/popup-gate'

describe('PopupGate', () => {
  it('blocks pop-ups the user never asked for', () => {
    const gate = new PopupGate()
    expect(gate.tryOpen(1_000)).toBe(false)
    expect(gate.tryOpen(1_000_000)).toBe(false)
  })

  it('allows exactly one pop-up per click', () => {
    const gate = new PopupGate()
    gate.noteActivation(1_000)
    expect(gate.tryOpen(1_100)).toBe(true)
    expect(gate.tryOpen(1_200)).toBe(false)
    gate.noteActivation(2_000)
    expect(gate.tryOpen(2_050)).toBe(true)
  })

  it('expires the click after the activation window', () => {
    const gate = new PopupGate()
    gate.noteActivation(0)
    expect(gate.tryOpen(USER_ACTIVATION_MS + 1)).toBe(false)
    gate.noteActivation(10_000)
    expect(gate.tryOpen(10_000 + USER_ACTIVATION_MS)).toBe(true)
  })
})

describe('isActivatingInput', () => {
  it.each(['mouseDown', 'keyDown', 'rawKeyDown', 'touchEnd', 'pointerDown'])(
    '%s counts as a user action',
    (type) => {
      expect(isActivatingInput(type)).toBe(true)
    }
  )

  it.each(['mouseMove', 'mouseWheel', 'mouseEnter', 'keyUp', 'gestureScrollUpdate'])(
    '%s does not',
    (type) => {
      expect(isActivatingInput(type)).toBe(false)
    }
  )
})
