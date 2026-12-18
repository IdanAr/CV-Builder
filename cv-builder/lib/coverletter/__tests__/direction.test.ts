import { describe, it, expect } from 'vitest'
import { scriptRuns, textLanguage } from '../direction'

describe('textLanguage', () => {
  it('follows the text, whatever language the letter was stored with', () => {
    expect(textLanguage('שלום רב, אני מגישה מועמדות למשרה ב-Acme.', 'en')).toBe('he')
    expect(textLanguage('Dear Acme Hiring Team, I am applying.', 'he')).toBe('en')
  })

  it('keeps the stored language while there is no text to read', () => {
    expect(textLanguage('', 'he')).toBe('he')
    expect(textLanguage(' 123 - ', 'he')).toBe('he')
  })
})

describe('scriptRuns', () => {
  it('splits Latin phrases out of Hebrew text and loses no character', () => {
    const text = 'עבדתי ב-SAS Israel, Ltd על Python 3 במשך 5 שנים.'
    const runs = scriptRuns(text)
    expect(runs.map((r) => r.text).join('')).toBe(text)
    expect(runs.filter((r) => !r.rtl).map((r) => r.text)).toEqual(['SAS Israel, Ltd', 'Python 3'])
  })

  it('keeps numbers without Latin letters in the Hebrew run', () => {
    expect(scriptRuns('21 באוקטובר 2026')).toEqual([{ text: '21 באוקטובר 2026', rtl: true }])
  })

  it('returns one left-to-right run for Latin-only text and none for empty text', () => {
    expect(scriptRuns('a@b.com · 050-1 · https://x.io')).toEqual([{ text: 'a@b.com · 050-1 · https://x.io', rtl: false }])
    expect(scriptRuns('')).toEqual([])
  })
})
