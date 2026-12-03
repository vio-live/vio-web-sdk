import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTION_HOLD_MAX_MS, connectionHeld, holdConnection, resetConnection, whenConnectionFree } from './connection.js'

/** Who goes first on the connection (connection.ts): a preference with an end, never a lock. */

beforeEach(() => {
  vi.useFakeTimers()
  resetConnection()
})
afterEach(() => {
  resetConnection()
  vi.useRealTimers()
})

describe('holding the connection', () => {
  it('with nobody holding it, what asks runs at once', () => {
    const task = vi.fn()
    expect(connectionHeld()).toBe(false)
    whenConnectionFree(task)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('held, what asks waits for the last hold to let go — in the order it asked', () => {
    const order: string[] = []
    const first = holdConnection()
    const second = holdConnection()
    whenConnectionFree(() => order.push('snapshot'))
    whenConnectionFree(() => order.push('cart'))
    expect(connectionHeld()).toBe(true)
    first()
    first() // letting go twice counts once
    expect(order).toEqual([])
    second()
    expect(order).toEqual(['snapshot', 'cart'])
    expect(connectionHeld()).toBe(false)
  })

  it('a hold nobody lets go ends by itself', () => {
    const task = vi.fn()
    holdConnection()
    whenConnectionFree(task)
    vi.advanceTimersByTime(CONNECTION_HOLD_MAX_MS - 1)
    expect(task).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('a task that throws does not keep the others waiting', () => {
    const after = vi.fn()
    const release = holdConnection()
    whenConnectionFree(() => {
      throw new Error('boom')
    })
    whenConnectionFree(after)
    expect(() => release()).not.toThrow()
    expect(after).toHaveBeenCalledTimes(1)
  })
})
