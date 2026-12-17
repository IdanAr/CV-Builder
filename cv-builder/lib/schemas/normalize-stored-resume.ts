// lib/schemas/normalize-stored-resume.ts
//
// `Resume.data` and `Resume.meta` are stored as Mongoose Mixed, so nothing
// checks them on the way out of the database: a document saved before a
// design setting existed simply lacks it, and one saved under an older range
// can hold a value today's schema rejects. Every read that hands a résumé to
// the editor, a template or an exporter goes through normalizeStoredResume,
// so each of them gets a complete, valid `meta` without its own fallbacks.
//
// Nothing here writes back. A read never changes the stored document.
import type { z } from 'zod'
import { ResumeDataSchema, ResumeMetaSchema, type ResumeData, type ResumeMeta } from './resume.zod'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function where(resumeId?: string): string {
  return resumeId ? `résumé ${resumeId}` : 'a stored résumé'
}

// Array indices collapse to [] so a log line names the field, not the entry.
function pathOf(issue: z.core.$ZodIssue): string {
  return issue.path.map((part) => (typeof part === 'number' ? '[]' : String(part))).join('.') || '(root)'
}

/**
 * The stored design settings, made complete and valid field by field. A
 * missing field gets its schema default; an invalid one gets its default too
 * and is logged by key (never by value). Every valid choice is kept, so one
 * bad field never resets the rest of the design. Keys the schema no longer
 * knows are dropped from what is returned (not from the database).
 */
export function normalizeStoredMeta(stored: unknown, resumeId?: string): ResumeMeta {
  const raw = isPlainObject(stored) ? stored : {}
  const out: Record<string, unknown> = {}
  const replaced: string[] = []

  for (const [key, field] of Object.entries(ResumeMetaSchema.shape)) {
    const parsed = (field as z.ZodType).safeParse(raw[key])
    if (parsed.success) {
      out[key] = parsed.data
    } else {
      // Every meta field carries a .default(), so parsing undefined yields it
      // (a fresh value each time, e.g. its own sectionOrder array).
      out[key] = (field as z.ZodType).parse(undefined)
      replaced.push(key)
    }
  }

  if (replaced.length > 0) {
    console.warn(`[normalizeStoredMeta] ${where(resumeId)}: invalid meta ${replaced.join(', ')} replaced with defaults`)
  }
  return out as ResumeMeta
}

/**
 * Checks the stored career data and returns it exactly as stored. Unlike
 * meta, an invalid `data` is logged but not cleaned: the editor autosaves
 * `data` whole, so returning Zod's stripped copy would delete whatever the
 * parse dropped from the database on the user's next keystroke.
 */
export function checkStoredData(stored: unknown, resumeId?: string): ResumeData {
  if (!isPlainObject(stored)) return {}
  const parsed = ResumeDataSchema.safeParse(stored)
  if (!parsed.success) {
    const paths = [...new Set(parsed.error.issues.map(pathOf))]
    console.warn(`[checkStoredData] ${where(resumeId)}: data does not match the schema at ${paths.join(', ')}`)
  }
  return stored as ResumeData
}

// An intersection rather than Omit<T, 'data' | 'meta'>: Mongoose's lean
// document type carries an index signature, and Omit over it drops every named
// key (_id, title, updatedAt, ...).
type Normalized<T> = T & { data: ResumeData; meta: ResumeMeta }

/**
 * A stored résumé document with a complete `meta` and a checked `data`. Every
 * other field is passed through, and the input is not mutated. `null` (a
 * lookup that found nothing) passes through as `null`.
 */
export function normalizeStoredResume<T extends { _id?: unknown; data?: unknown; meta?: unknown }>(doc: T): Normalized<T>
export function normalizeStoredResume(doc: null): null
export function normalizeStoredResume<T extends { _id?: unknown; data?: unknown; meta?: unknown }>(
  doc: T | null
): Normalized<T> | null
export function normalizeStoredResume<T extends { _id?: unknown; data?: unknown; meta?: unknown }>(doc: T | null) {
  if (!doc) return null
  const id = doc._id === undefined ? undefined : String(doc._id)
  return { ...doc, data: checkStoredData(doc.data, id), meta: normalizeStoredMeta(doc.meta, id) }
}
