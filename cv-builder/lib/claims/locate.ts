// Where the phrases the hallucination guard flagged sit in a CV.
//
// A stored claim is only the phrase, lower-cased ("b2b"), with no record of the
// line it came from. The editor needs the line: to say where to look, to open
// the right field, and to highlight the words in the preview. The preview
// layer searches rendered text with the same `findPhrase`, so what the bar
// lists and what is highlighted cannot disagree about what counts as a match.
import { parseRichText } from '@/lib/rich-text'
import { resolveWorkRoles } from '@/lib/roles'
import type { ResumeData } from '@/lib/schemas/resume.zod'

/** A phrase's [start, end) offsets. */
export type PhraseRange = [number, number]

/**
 * Every whole occurrence of `phrase`, case-insensitively. "Whole" means not
 * touching another letter or digit, so "java" skips JavaScript and "31" skips
 * a phone number. Word boundaries (\b) would not do: claims end in "%" or "+".
 */
export function findPhrase(text: string, phrase: string): PhraseRange[] {
  const words = phrase.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const body = words.map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s+')
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu')
  return Array.from(text.matchAll(pattern), (m): PhraseRange => [m.index, m.index + m[0].length])
}

/** One field the tailoring pipeline can rewrite. */
export interface ClaimTarget {
  /** "summary", or "bullet-N" counting every work bullet in order. The highlight layer builds the same keys from the DOM. */
  key: string
  section: 'basics' | 'work'
  /** What the review bar calls this place: "Summary", or the employer. */
  place: string
  /** As stored, with its bold/italic markers: matches the form field's value. */
  raw: string
  /** As rendered, without markers. */
  text: string
}

function target(key: string, section: ClaimTarget['section'], place: string, raw: string): ClaimTarget {
  return { key, section, place, raw, text: parseRichText(raw).map((run) => run.text).join('') }
}

/**
 * The summary and every work bullet, in template order. These are the only
 * fields runAtsFixPipeline rewrites; searching anywhere else would flag words
 * the user typed themselves, such as a skill with the same name.
 */
export function claimTargets(data: ResumeData): ClaimTarget[] {
  const out: ClaimTarget[] = []
  if (data.basics?.summary) out.push(target('summary', 'basics', 'Summary', data.basics.summary))
  let bullet = 0
  for (const job of data.work ?? []) {
    for (const role of resolveWorkRoles(job)) {
      for (const highlight of role.highlights ?? []) {
        out.push(target(`bullet-${bullet++}`, 'work', job.name?.trim() || 'Work experience', highlight))
      }
    }
  }
  return out
}

export interface ClaimLocation {
  /** The phrase as the CV writes it: "B2B" for the stored claim "b2b". */
  wording: string
  targets: ClaimTarget[]
}

export function locateClaim(data: ResumeData, claim: string): ClaimLocation | null {
  let wording: string | null = null
  const targets: ClaimTarget[] = []
  for (const t of claimTargets(data)) {
    const [first] = findPhrase(t.text, claim)
    if (!first) continue
    wording ??= t.text.slice(...first)
    targets.push(t)
  }
  return wording === null ? null : { wording, targets }
}

/**
 * Claims still waiting for the user. A claim that was in the text when the CV
 * opened and no longer is has been edited out, so there is nothing left to
 * check. One that was already missing stays: we cannot tell whether the user
 * removed it or the search missed it, so only the user may clear it.
 */
export function openClaims(
  claims: readonly string[],
  confirmed: ReadonlySet<string>,
  presentAtOpen: ReadonlySet<string>,
  data: ResumeData
): string[] {
  return claims.filter(
    (claim) => !confirmed.has(claim) && (!presentAtOpen.has(claim) || locateClaim(data, claim) !== null)
  )
}

/** The claim to show: the selected one while open, else the next open one after it. */
export function resolveActive(
  all: readonly string[],
  open: readonly string[],
  selected: string | null
): string | null {
  if (open.length === 0) return null
  if (selected === null) return open[0]
  if (open.includes(selected)) return selected
  return all.slice(all.indexOf(selected) + 1).find((claim) => open.includes(claim)) ?? open[0]
}
