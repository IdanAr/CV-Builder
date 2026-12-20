// lib/ai/cover-letter/voice.ts
// Checks on how a letter sounds, from the owner's blind read of 2026-12-20,
// where the writer lost to the old one: letters that copy the posting's "we"
// and speak as the employer, calendar dates retold from the CV, and sentences
// that argue against the candidate. Patterns only, so they catch the plain
// cases and leave the rest to the critique.

const QUOTED = /"[^"]*"|“[^”]*”/g
const EMPLOYER_PRONOUN = /(?<![\p{L}\p{N}])(?:[Ww]e|[Oo]urs?|[Uu]s|[Oo]urselves|ו?אנחנו|ו?אנו|ו?שלנו)(?![\p{L}\p{N}])/u

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether the sentence uses "we", "our" or "us" outside quotation marks. "US" is the country; the company's own name does not count. */
export function speaksAsEmployer(text: string, company: string): boolean {
  let own = text.replace(QUOTED, ' ')
  if (company.trim()) own = own.replace(new RegExp(escape(company.trim()), 'gi'), ' ')
  return EMPLOYER_PRONOUN.test(own)
}

const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec'
const DATE = new RegExp(`(?<![\\p{L}\\d.,$₪€£])(?:(?:${MONTH})\\.?\\s+)?((?:19|20)\\d{2})(?:-(?:0[1-9]|1[0-2]))?(?![\\d%]|[.,]\\d)`, 'gu')
const BEFORE_YEAR = /(?:\b(?:since|from|to|in|until|till|by|between|and|during|of|early|late|mid|before|after|through)|[בלמ]-?|שנת|עד|מאז)[\s-]*$/i
const AFTER_YEAR = /^\s*(?:-|–|to|until|and)\s*(?:19|20)\d{2}/i

/**
 * Calendar dates in the sentence ("July 2022", "2013-06", "since 2021").
 * A bare year counts only where a date would stand, so "2000 nurses" is an
 * amount. A year in one of the allowed texts (a posting quote, the role, the company) is allowed.
 */
export function calendarDates(text: string, allowedIn: string[]): string[] {
  const found: string[] = []
  for (const m of text.matchAll(DATE)) {
    const [raw, year] = m
    if (allowedIn.some((a) => a.includes(year))) continue
    const dated = raw !== year || BEFORE_YEAR.test(text.slice(0, m.index)) || AFTER_YEAR.test(text.slice(m.index! + raw.length))
    if (dated) found.push(raw)
  }
  return found
}

const AGAINST = [
  /\bno paid (?:role|work|job)\b/i,
  /\bI (?:do not|don['’]t) (?:meet|have|yet)\b/i,
  /\bI (?:have not|haven['’]t|have never|lack)\b/i,
  /\b(?:is|be) a stretch\b|\bstretch from\b/i,
  /\bindirect in my\b/i,
  /\b(?:closest|nearest) (?:\w+ )?(?:I have|I['’]ve|of)\b/i,
  /\ba different (?:setting|field|domain|industry)\b/i,
  /\badjacent to\b/i,
]

/** Whether the sentence tells the reader what the candidate lacks or how distant the experience is. */
export const speaksAgainstCandidate = (text: string): boolean => AGAINST.some((re) => re.test(text))

/** The text without fact sheet labels ("(F1)", "(F4, F5)") the model sometimes writes into a sentence. */
export const stripFactLabels = (text: string): string => text.replace(/\s*[([]F\d+(?:\s*(?:,|and|-|–)\s*F\d+)*[)\]]/g, '')
