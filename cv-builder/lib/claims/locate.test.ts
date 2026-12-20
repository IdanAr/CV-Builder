import { describe, it, expect } from 'vitest'
import { findPhrase, claimTargets, locateClaim, openClaims, resolveActive } from './locate'
import type { ResumeData } from '@/lib/schemas/resume.zod'

const slices = (text: string, phrase: string) => findPhrase(text, phrase).map(([a, b]) => text.slice(a, b))

describe('findPhrase', () => {
  it('finds every whole occurrence, whatever the case', () => {
    expect(slices('B2B and b2b sales', 'b2b')).toEqual(['B2B', 'b2b'])
  })

  it('does not match inside a longer word or number', () => {
    expect(slices('JavaScript', 'java')).toEqual([])
    expect(slices('call 054-3131379', '31')).toEqual([])
    expect(slices('1400 users', '40')).toEqual([])
  })

  it('handles the symbols claims are made of', () => {
    expect(slices('grew 40% in C++, saved $2M via CI/CD.', '40%')).toEqual(['40%'])
    expect(slices('grew 40% in C++, saved $2M via CI/CD.', 'c++')).toEqual(['C++'])
    expect(slices('grew 40% in C++, saved $2M via CI/CD.', '$2m')).toEqual(['$2M'])
    expect(slices('grew 40% in C++, saved $2M via CI/CD.', 'ci/cd')).toEqual(['CI/CD'])
  })

  it('matches a phrase across any run of whitespace, and ignores a blank phrase', () => {
    expect(slices('machine\n learning', 'machine learning')).toEqual(['machine\n learning'])
    expect(slices('anything', '  ')).toEqual([])
  })

  it('works next to non-Latin text', () => {
    expect(slices('ניהול SaaS בענן', 'saas')).toEqual(['SaaS'])
    expect(slices('בSaaS', 'saas')).toEqual([])
  })
})

const data: ResumeData = {
  basics: { name: 'B2B Person', summary: 'Decisions across **B2B** and SaaS.' },
  work: [
    { name: 'SAS Israel', position: 'Architect', highlights: ['Built SQL pipelines', 'Led SaaS rollout'] },
    { name: 'Acme', roles: [{ id: 'r', position: 'Dev', highlights: ['Cut costs 40%'] }] },
  ],
  skills: [{ name: 'Data', keywords: ['Tableau'] }],
}

describe('claimTargets', () => {
  it('lists the summary, then every bullet in the order the templates draw them', () => {
    expect(claimTargets(data).map((t) => [t.place, t.text, t.raw])).toEqual([
      ['Summary', 'Decisions across B2B and SaaS.', 'Decisions across **B2B** and SaaS.'],
      ['SAS Israel', 'Built SQL pipelines', 'Built SQL pipelines'],
      ['SAS Israel', 'Led SaaS rollout', 'Led SaaS rollout'],
      ['Acme', 'Cut costs 40%', 'Cut costs 40%'],
    ])
  })

  it('copes with an empty CV', () => {
    expect(claimTargets({})).toEqual([])
  })
})

describe('locateClaim', () => {
  it('reports the wording used in the CV and every place it appears', () => {
    const found = locateClaim(data, 'saas')
    expect(found?.wording).toBe('SaaS')
    expect(found?.targets.map((t) => t.place)).toEqual(['Summary', 'SAS Israel'])
  })

  it('only looks at text the AI may have written', () => {
    expect(locateClaim(data, 'tableau')).toBeNull()
  })
})

describe('openClaims', () => {
  const claims = ['b2b', 'saas', 'gone']
  const none = new Set<string>()

  it('drops a claim once it is confirmed', () => {
    expect(openClaims(claims, new Set(['b2b']), new Set(['b2b', 'saas']), data)).toEqual(['saas', 'gone'])
  })

  it('drops a claim the user edited out, but keeps one that was never in the text', () => {
    const edited = { ...data, basics: { summary: 'Decisions across SaaS.' } }
    expect(openClaims(claims, none, new Set(['b2b', 'saas']), edited)).toEqual(['saas', 'gone'])
  })
})

describe('resolveActive', () => {
  const all = ['a', 'b', 'c']
  it('keeps the selected claim while it is open', () => {
    expect(resolveActive(all, ['a', 'b'], 'b')).toBe('b')
  })
  it('moves on to the next open claim, wrapping to the first', () => {
    expect(resolveActive(all, ['a', 'c'], 'b')).toBe('c')
    expect(resolveActive(all, ['a', 'b'], 'c')).toBe('a')
  })
  it('starts at the first claim and ends with none', () => {
    expect(resolveActive(all, all, null)).toBe('a')
    expect(resolveActive(all, [], 'a')).toBeNull()
  })
})
