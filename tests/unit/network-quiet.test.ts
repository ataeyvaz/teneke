import { describe, expect, it } from 'vitest'
import {
  MAX_SETTLE_MS,
  NetworkActivity,
  QUIET_MS,
  settleDelay
} from '../../src/main/tabs/network-quiet'

describe('settleDelay', () => {
  it('a page with no requests is settled at once', () => {
    expect(settleDelay(1000, 1000, null)).toBe(0)
  })

  it('waits until the last request is QUIET_MS old', () => {
    expect(settleDelay(1000, 900, 1000)).toBe(QUIET_MS)
    expect(settleDelay(1500, 900, 1000)).toBe(QUIET_MS - 500)
    expect(settleDelay(1000 + QUIET_MS, 900, 1000)).toBe(0)
  })

  it('never waits past the cap, even when requests go on', () => {
    const stopped = 1000
    expect(settleDelay(stopped + MAX_SETTLE_MS - 100, stopped, stopped + MAX_SETTLE_MS - 100)).toBe(
      100
    )
    expect(settleDelay(stopped + MAX_SETTLE_MS, stopped, stopped + MAX_SETTLE_MS)).toBe(0)
  })
})

describe('NetworkActivity', () => {
  it('keeps the latest request time per page and forgets closed pages', () => {
    let now = 5
    const activity = new NetworkActivity(() => now)
    activity.touch(3)
    now = 9
    activity.touch(3)
    activity.touch(undefined)
    activity.touch(-1)
    expect(activity.lastActivity(3)).toBe(9)
    expect(activity.lastActivity(4)).toBeNull()
    activity.forget(3)
    expect(activity.lastActivity(3)).toBeNull()
  })
})
