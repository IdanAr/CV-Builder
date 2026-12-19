import { MongoClient } from 'mongodb'

const MONGODB_URI = process.env.MONGODB_URI

if (!MONGODB_URI) {
  throw new Error('MONGODB_URI environment variable is not defined')
}

declare global {
  var __mongoClientPromise: Promise<MongoClient> | undefined
}

// Matches MAX_POOL_SIZE in lib/db.ts. This is the second of the two pools a
// warm serverless instance holds (this one backs the Auth.js adapter), so
// leaving the driver default of 100 here would undo the cap set there.
const MAX_POOL_SIZE = 10

function connect(): Promise<MongoClient> {
  const client = new MongoClient(MONGODB_URI as string, { maxPoolSize: MAX_POOL_SIZE })
  const promise = client.connect()

  // This handler does two jobs when Atlas is unreachable (server selection
  // times out, ReplicaSetNoPrimary):
  //
  // - It marks the rejection as handled. Callers still get the error through
  //   their own `await`, but a failed dial that nobody is waiting on no longer
  //   surfaces as an `unhandledRejection`.
  // - It drops the failed promise from the cache, so the next caller dials
  //   again instead of re-awaiting the same rejection for the life of the warm
  //   instance, which left sign-in broken there until the container recycled.
  //   Same reasoning as the retry in lib/db.ts.
  promise.catch(() => {
    if (global.__mongoClientPromise === promise) global.__mongoClientPromise = undefined
    // Stop the failed client's background monitoring; nothing else holds it.
    client.close().catch(() => {})
  })

  return promise
}

/**
 * The shared MongoClient behind the Auth.js adapter and the account settings
 * code, connected on first use rather than on import.
 *
 * Connecting on import is what produced the `unhandledRejection:
 * MongoServerSelectionError` entries in production: every route that imports
 * lib/auth.ts (/, /signin, the dashboard) dialled Atlas on a cold start even
 * though, with JWT sessions, only sign-in actually uses the adapter, and a
 * failed dial had nobody listening for it.
 *
 * Cached on `globalThis` in every environment: in development it survives hot
 * reloads, and on a serverless instance it is shared by every request the
 * instance serves, as the module-level promise was before.
 */
export default function getMongoClient(): Promise<MongoClient> {
  if (!global.__mongoClientPromise) global.__mongoClientPromise = connect()
  return global.__mongoClientPromise
}
