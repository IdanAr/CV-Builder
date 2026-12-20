import dbConnect from '@/lib/db'
import Resume from '@/models/Resume'
import CoverLetter from '@/models/CoverLetter'
import { sectionsFilledCount } from '@/lib/sections'
import type { CreateResumeInput, PatchResumeInput } from '@/lib/schemas/resume.zod'
import { scoreResume } from '@/lib/ats/scorer'
import { normalizeStoredResume } from '@/lib/schemas/normalize-stored-resume'

export async function listResumes(userId: string) {
  await dbConnect()
  const resumes = (await Resume.find({ userId }).sort({ updatedAt: -1 }).lean()).map((r) => normalizeStoredResume(r))
  const titleById = new Map<string, string>(resumes.map((r) => [String(r._id), r.title]))

  // Cache-aside: reuse a resume's formatScore when it was computed at or
  // after the resume's last edit; recompute (and persist) otherwise. Editing
  // a resume already bumps `updatedAt` via the schema's timestamps, so that
  // alone is the staleness signal — no separate invalidation step needed.
  const now = new Date()
  const bulkOps: Array<{
    updateOne: { filter: { _id: unknown }; update: { $set: { cachedFormatScore: number; formatScoreComputedAt: Date } } }
  }> = []

  const results = resumes.map((r) => {
    const isFresh =
      r.cachedFormatScore !== undefined &&
      r.formatScoreComputedAt !== undefined &&
      r.formatScoreComputedAt >= r.updatedAt
    const formatScore = isFresh
      ? r.cachedFormatScore
      : scoreResume(r.data, '').breakdown.format

    if (!isFresh) {
      bulkOps.push({
        updateOne: {
          filter: { _id: r._id },
          update: { $set: { cachedFormatScore: formatScore, formatScoreComputedAt: now } },
        },
      })
    }

    return {
      ...r,
      sectionsFilledCount: sectionsFilledCount(r.data),
      formatScore,
      parentResumeTitle: r.parentResumeId ? titleById.get(String(r.parentResumeId)) : undefined,
    }
  })

  // Awaited (not fire-and-forget): a Vercel serverless function can be frozen
  // right after the response is sent, so an un-awaited write isn't reliable.
  // { timestamps: false } is required — without it this bulkWrite bumps
  // updatedAt itself, which (since it's set a moment after the
  // formatScoreComputedAt captured above) immediately re-invalidates the
  // very cache entry it just wrote, defeating the cache on every read.
  if (bulkOps.length > 0) {
    await Resume.bulkWrite(bulkOps, { timestamps: false })
  }

  return results
}

/** Lightweight id/title pairs for pickers (applications table resume column). */
export async function listResumeOptions(userId: string) {
  await dbConnect()
  const resumes = await Resume.find({ userId }, 'title').sort({ updatedAt: -1 }).lean()
  return resumes.map((r) => ({ id: String(r._id), title: r.title }))
}

// Every caller that renders, exports, scores or edits a résumé reads it here,
// so this is where a stored document gets a complete `meta` (see
// normalize-stored-resume.ts). duplicateResume deliberately reads the raw
// document instead: a copy should carry the source exactly as stored.
export async function getResume(userId: string, id: string) {
  await dbConnect()
  return normalizeStoredResume(await Resume.findOne({ _id: id, userId }).lean())
}

// `parentResumeId` is deliberately not part of CreateResumeSchema/CreateResumeInput
// — it's not something a client of POST /api/resumes should be able to set
// arbitrarily (there's no ownership check on an attacker-supplied id, only on
// how it's later *displayed* via listResumes' scoped title lookup). Trusted
// server-side callers (job-search's tailoring pipeline) pass it here instead,
// the same lineage field duplicateResume() sets directly via Resume.create.
export async function createResume(
  userId: string,
  input: CreateResumeInput,
  options?: { parentResumeId?: string }
) {
  await dbConnect()
  const resume = await Resume.create({ userId, ...input, parentResumeId: options?.parentResumeId })
  return resume.toObject()
}

/**
 * Patch fields that say something *about* a CV without changing it. Writing
 * only these must not count as an edit, or starring a CV would move it to the
 * top of "last edited" and change the date shown beside it.
 */
const NOT_AN_EDIT: ReadonlySet<string> = new Set(['isFavorite', 'pendingApprovals'])

export async function patchResume(userId: string, id: string, patch: PatchResumeInput) {
  await dbConnect()

  const setPayload: Record<string, unknown> = {}

  if (patch.title !== undefined) setPayload.title = patch.title
  if (patch.data !== undefined) setPayload.data = patch.data
  if (patch.applicationStatus !== undefined) setPayload.applicationStatus = patch.applicationStatus
  if (patch.targetCompany !== undefined) setPayload.targetCompany = patch.targetCompany
  if (patch.targetRole !== undefined) setPayload.targetRole = patch.targetRole
  if (patch.pendingApprovals !== undefined) setPayload.pendingApprovals = patch.pendingApprovals
  if (patch.isFavorite !== undefined) setPayload.isFavorite = patch.isFavorite
  if (patch.meta !== undefined) {
    for (const [key, value] of Object.entries(patch.meta)) {
      if (value !== undefined) setPayload[`meta.${key}`] = value
    }
  }

  const keys = Object.keys(setPayload)
  const isEdit = keys.length === 0 || keys.some((key) => !NOT_AN_EDIT.has(key))

  return normalizeStoredResume(
    await Resume.findOneAndUpdate(
      { _id: id, userId },
      { $set: setPayload },
      isEdit ? { new: true } : { new: true, timestamps: false }
    ).lean()
  )
}

export async function deleteResume(userId: string, id: string): Promise<boolean> {
  await dbConnect()
  return deleteResumeWithLetters(userId, id)
}

/**
 * Deletes a CV and its cover letters: a CV's letters belong to it, nothing
 * else points at them. Every path that deletes a CV goes through here, so no
 * letter (and the posting text it keeps) outlives its CV. Expects a connection.
 */
export async function deleteResumeWithLetters(userId: string, id: string): Promise<boolean> {
  const result = await Resume.deleteOne({ _id: id, userId })
  if (result.deletedCount === 0) return false
  await CoverLetter.deleteMany({ userId, resumeId: id })
  return true
}

export async function duplicateResume(
  userId: string,
  id: string,
  overrides?: { targetCompany?: string; targetRole?: string }
) {
  await dbConnect()
  const source = await Resume.findOne({ _id: id, userId }).lean()
  if (!source) return null

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _id, createdAt, updatedAt, __v, coverLetterMigrated, ...rest } = source as typeof source & { __v?: number }
  const copy = await Resume.create({
    ...rest,
    userId,
    title: `Copy of ${rest.title}`,
    parentResumeId: String(_id),
    applicationStatus: 'draft',
    isFavorite: false,
    targetCompany: overrides?.targetCompany ?? rest.targetCompany,
    targetRole: overrides?.targetRole ?? rest.targetRole,
  })
  return copy.toObject()
}
