import { NextResponse } from 'next/server'
import { verifySignatureAppRouter } from '@upstash/qstash/nextjs'
import { runScanForProfile } from '@/lib/jobsearch/scan'
import { apiError, handleRouteError } from '@/lib/api/route-errors'
import { ScanJobMessageSchema } from '@/lib/schemas/jobsearch.zod'

// QStash callback target (see lib/jobsearch/queue.ts's publishScanJob and
// vercel.json's cron route). verifySignatureAppRouter rejects any request
// whose `Upstash-Signature` header doesn't verify against
// QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY before this handler
// body ever runs — this route triggers real AI spend via
// runScanForProfile()'s apply pipeline, so it must never be reachable by an
// unsigned POST (design spec §6/§12 risk 3).
// No route in this app set maxDuration, leaving both scan entry points on the
// platform default — which is well under what a scan can legitimately need.
// runApplyPipeline makes two Claude calls, the client allows ~60s each
// (timeout 30s, maxRetries 1 in lib/ai/models.ts), and a scan runs up to
// PER_PROFILE_DAILY_DRAFT_CAP backlog items plus that many new postings.
//
// 60 is the ceiling available on every Vercel plan, so it is the safe value
// to commit rather than one that fails to deploy on Hobby. It does not cover
// the pathological worst case; the lever for that is the per-invocation draft
// caps in lib/jobsearch/apply.ts, which is a throughput decision rather than
// a correctness one and is deliberately left alone here. What this does buy
// is a predictable, documented ceiling instead of an implicit platform one.
export const maxDuration = 60

async function handler(req: Request) {
  try {
    // A 400 rather than a 500 matters here: QStash retries a 5xx, and a
    // malformed message will never succeed however often it is retried.
    const parsed = ScanJobMessageSchema.safeParse(await req.json())
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Validation failed', 400, parsed.error.issues)
    }
    const result = await runScanForProfile(parsed.data.userId, parsed.data.profileId)
    return NextResponse.json({ result })
  } catch (err) {
    return handleRouteError(err, 'POST /api/jobsearch/scan/worker')
  }
}

// verifySignatureAppRouter() reads QSTASH_CURRENT_SIGNING_KEY /
// QSTASH_NEXT_SIGNING_KEY from process.env at the moment it's *called*, not
// lazily per-request. Calling it eagerly at module-import time is fine in
// production (env vars are set before the process starts handling
// requests), but it means the wrapped handler is built once and reused —
// so we defer that one-time build to the first incoming request instead of
// module load. This keeps identical runtime behavior while avoiding an
// import-time crash in any environment where the signing-key env vars
// aren't set until after this module has already been imported (e.g. a
// test that configures them in `beforeEach`).
//
// The construction itself happens inside the request's try/catch below
// (not just the call to the built handler) because verifySignatureAppRouter()
// also throws synchronously, at construction time, when none of
// QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY / QSTASH_REGION are
// set — e.g. a deployer who forgot to configure the QStash env vars. Without
// the construction inside the try block, that throw would propagate as an
// unhandled crash (a generic Next.js 500) instead of this route's intended
// clean 401.
let verifiedHandler: ((request: Request, params?: unknown) => Promise<Response>) | undefined

export async function POST(request: Request, params?: unknown) {
  try {
    if (!verifiedHandler) {
      verifiedHandler = verifySignatureAppRouter(handler)
    }
    return await verifiedHandler(request, params)
  } catch (err) {
    // The underlying Receiver throws (rather than returning a rejecting
    // Response) when the `Upstash-Signature` header is present but
    // malformed (e.g. not a valid compact JWS) — that must still be
    // treated as "not verified", not as an unhandled crash that could let
    // the request fall through.
    console.error('[POST /api/jobsearch/scan/worker] signature verification failed', err)
    return apiError('UNAUTHORIZED', 'Invalid signature', 401)
  }
}
