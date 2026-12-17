import { auth } from '@/lib/auth'
import { NextResponse } from 'next/server'
import { setScrapedJobDismissed, deleteScrapedJob, restoreScrapedJob } from '@/lib/api/scraped-jobs'
import { apiError, handleRouteError } from '@/lib/api/route-errors'
import { PatchScrapedJobSchema } from '@/lib/schemas/jobsearch.zod'

export const PATCH = auth(async function PATCH(req, { params }: { params: Promise<{ id: string }> }) {
  if (!req.auth?.user?.id) {
    return apiError('UNAUTHORIZED', 'Unauthorized', 401)
  }
  try {
    const { id } = await params
    const parsed = PatchScrapedJobSchema.safeParse(await req.json())
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'dismissed (boolean) or deleted (false) is required', 400, parsed.error.issues)
    }
    const body = parsed.data
    // `deleted: false` drops the tombstone so the next scan can find the
    // posting again. There is deliberately no `deleted: true` here — deleting
    // goes through DELETE, which also handles the résumé cascade.
    if ('deleted' in body) {
      const restored = await restoreScrapedJob(req.auth.user.id, id)
      if (!restored) return apiError('NOT_FOUND', 'Not found', 404)
      return NextResponse.json({ ok: true })
    }
    // setScrapedJobDismissed returns false for both "not found" and "already
    // submitted, can't toggle a terminal state" — collapsed to 404 here since
    // the UI never offers the dismiss/restore control on a submitted job, so
    // the distinction isn't user-facing in practice.
    const updated = await setScrapedJobDismissed(req.auth.user.id, id, body.dismissed)
    if (!updated) return apiError('NOT_FOUND', 'Not found', 404)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return handleRouteError(err, 'PATCH /api/jobsearch/scraped-jobs/[id]')
  }
})

export const DELETE = auth(async function DELETE(req, { params }: { params: Promise<{ id: string }> }) {
  if (!req.auth?.user?.id) {
    return apiError('UNAUTHORIZED', 'Unauthorized', 401)
  }
  try {
    const { id } = await params
    const { deleted, deletedDraftResume } = await deleteScrapedJob(req.auth.user.id, id)
    if (!deleted) return apiError('NOT_FOUND', 'Not found', 404)
    // Reported back so the client can tell the user its tailored resume went
    // too, instead of it quietly vanishing from their library.
    return NextResponse.json({ ok: true, deletedDraftResume })
  } catch (err) {
    return handleRouteError(err, 'DELETE /api/jobsearch/scraped-jobs/[id]')
  }
})
