// Guards the connection handling of lib/mongodb.ts, the MongoClient behind the
// Auth.js adapter and the account settings code.
//
// Production logged `unhandledRejection: MongoServerSelectionError` (and once
// `MongoNetworkTimeoutError`) on /, /signin and dashboard pages whenever Atlas
// was briefly unreachable. Those pages never touch the adapter: with JWT
// sessions it only runs during sign-in. The module used to call
// `client.connect()` the moment it was imported, so every cold lambda that
// imported lib/auth.ts dialled Atlas with nobody awaiting the result, and a
// failed dial surfaced as an unhandled rejection. The rejected promise was
// also kept for the life of the instance, so sign-in on that warm instance kept
// failing until it recycled. These tests pin both halves of the fix.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const connect = vi.fn()
const close = vi.fn()
const constructed: unknown[][] = []

vi.mock('mongodb', () => ({
  MongoClient: class {
    constructor(...args: unknown[]) {
      constructed.push(args)
    }
    // Like the real driver, connect() resolves to the client itself.
    async connect() {
      await connect()
      return this
    }
    close() {
      return close()
    }
  },
}))

async function freshModule() {
  vi.resetModules()
  delete (globalThis as Record<string, unknown>).__mongoClientPromise
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/mongodb-unit-test'
  return import('@/lib/mongodb')
}

const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => unhandled.push(reason)

beforeEach(() => {
  connect.mockReset()
  close.mockReset().mockResolvedValue(undefined)
  constructed.length = 0
  unhandled.length = 0
  process.on('unhandledRejection', onUnhandled)
})

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
})

// Lets the event loop reach the point where Node reports unhandled rejections.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('getMongoClient', () => {
  it('does not dial the database just because the module was imported', async () => {
    connect.mockRejectedValue(new Error('server selection timed out'))

    await freshModule()
    await settle()

    expect(connect).not.toHaveBeenCalled()
    expect(unhandled).toEqual([])
  })

  it('retries after a failure instead of caching the rejection', async () => {
    connect.mockRejectedValueOnce(new Error('transient atlas failure')).mockResolvedValueOnce(undefined)

    const { default: getMongoClient } = await freshModule()

    await expect(getMongoClient()).rejects.toThrow('transient atlas failure')
    await settle()
    // Before the fix this re-awaited the first rejection and never redialled.
    await expect(getMongoClient()).resolves.toBeDefined()
    expect(connect).toHaveBeenCalledTimes(2)
    // The failed client is closed so its monitoring timers do not linger.
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('shares one connection between callers once connected', async () => {
    connect.mockResolvedValue(undefined)

    const { default: getMongoClient } = await freshModule()
    const [a, b] = await Promise.all([getMongoClient(), getMongoClient()])
    const c = await getMongoClient()

    expect(a).toBe(b)
    expect(c).toBe(a)
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('keeps the pool bounded to match lib/db.ts', async () => {
    connect.mockResolvedValue(undefined)

    const { default: getMongoClient } = await freshModule()
    await getMongoClient()

    expect(constructed[0]?.[1]).toEqual(expect.objectContaining({ maxPoolSize: 10 }))
  })
})
