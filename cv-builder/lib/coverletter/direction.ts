// lib/coverletter/direction.ts
// Which way a letter reads. Pure and client-safe: the editor, the PDF template,
// the DOCX builder and the export input all decide it here.
import { detectLanguage } from '@/lib/ai/cover-letter/language'
import type { LetterLanguage } from './header'

const LETTER = /\p{L}/u
const HEBREW = /\p{Script=Hebrew}/u

/**
 * The language a letter's text is actually in. The stored language comes from
 * the posting, and an imported letter is always stored as 'en', so the text
 * wins; `stored` only answers while there is no text to read.
 */
export function textLanguage(text: string, stored: LetterLanguage): LetterLanguage {
  return LETTER.test(text) ? detectLanguage(text) : stored
}

// From a Latin letter to the last Latin letter or digit with no Hebrew between.
const LATIN_PHRASE = /\p{Script=Latin}(?:[^\p{Script=Hebrew}]*[\p{Script=Latin}\p{Nd}])?/gu

/**
 * A line cut into right-to-left and left-to-right runs, in reading order. Word
 * needs each run marked; a Latin phrase ("SAS Israel, Ltd") stays in one piece,
 * and punctuation and numbers around it belong to the Hebrew. Text with no
 * Hebrew at all is one left-to-right run.
 */
export function scriptRuns(text: string): { text: string; rtl: boolean }[] {
  if (!text) return []
  if (!HEBREW.test(text)) return [{ text, rtl: false }]
  const runs: { text: string; rtl: boolean }[] = []
  let at = 0
  for (const m of text.matchAll(LATIN_PHRASE)) {
    if (m.index > at) runs.push({ text: text.slice(at, m.index), rtl: true })
    runs.push({ text: m[0], rtl: false })
    at = m.index + m[0].length
  }
  if (at < text.length) runs.push({ text: text.slice(at), rtl: true })
  return runs
}
