import { describe, expect, it } from 'vitest'
import type { LoadPhase } from '../../src/shared/ipc'
import { indicatorOf } from '../../src/renderer/src/lib/load-indicator'

describe('indicatorOf', () => {
  it('goes from yellow to green while a page loads', () => {
    const phases: LoadPhase[] = ['started', 'responded', 'ready', 'done']
    expect(phases.map((phase) => indicatorOf(phase, true).tone)).toEqual([
      'yellow',
      'lime',
      'lightGreen',
      'green'
    ])
  })

  it('pulses only while loading', () => {
    expect(indicatorOf('started', true).busy).toBe(true)
    expect(indicatorOf('ready', true).busy).toBe(true)
    expect(indicatorOf('done', true).busy).toBe(false)
    expect(indicatorOf('failed', true).busy).toBe(false)
  })

  it('is red when the page failed to load', () => {
    expect(indicatorOf('failed', true)).toMatchObject({ tone: 'red', label: 'Sayfa yüklenemedi' })
  })

  it('is red whenever the internet connection is gone, whatever the page did', () => {
    for (const phase of ['idle', 'started', 'done', 'failed'] as const) {
      expect(indicatorOf(phase, false)).toMatchObject({
        tone: 'red',
        label: 'İnternet bağlantısı yok'
      })
    }
  })

  it('is neutral before anything loaded', () => {
    expect(indicatorOf('idle', true).tone).toBe('neutral')
  })
})
