import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ResumeMetaSchema } from '../resume.zod'
import { normalizeStoredMeta, checkStoredData, normalizeStoredResume } from '../normalize-stored-resume'

const DEFAULTS = ResumeMetaSchema.parse({})

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  warn.mockRestore()
})

describe('normalizeStoredMeta', () => {
  it('fills every field a document written before it existed is missing', () => {
    // A résumé saved before fontScale, sidebarRailWidth and excludedAtsKeywords
    // were added: its own choices survive, the rest come from the schema.
    const stored = { templateId: 'sidebar', primaryColor: '#123456' }

    const meta = normalizeStoredMeta(stored)

    expect(meta).toEqual({ ...DEFAULTS, templateId: 'sidebar', primaryColor: '#123456' })
    expect(warn).not.toHaveBeenCalled()
  })

  it('replaces only the invalid field with its default and keeps the rest of the design', () => {
    // pageMargins below today's 0.5 floor, and a layout that no longer exists.
    const stored = { ...DEFAULTS, templateId: 'modern', pageMargins: 0.2, layout: 'three-column', fontScale: 1.05 }

    const meta = normalizeStoredMeta(stored, 'r1')

    expect(meta.pageMargins).toBe(DEFAULTS.pageMargins)
    expect(meta.layout).toBe(DEFAULTS.layout)
    expect(meta.templateId).toBe('modern')
    expect(meta.fontScale).toBe(1.05)
  })

  it('logs which fields fell back, by key only, never the stored value', () => {
    normalizeStoredMeta({ pageMargins: 0.2, accentColor: 42 }, 'r1')

    expect(warn).toHaveBeenCalledTimes(1)
    const message = String(warn.mock.calls[0].join(' '))
    expect(message).toContain('r1')
    expect(message).toContain('pageMargins')
    expect(message).toContain('accentColor')
    expect(message).not.toContain('0.2')
    expect(message).not.toContain('42')
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an array', ['classic']],
    ['a string', 'classic'],
  ])('treats %s as an empty design and returns the defaults', (_label, stored) => {
    expect(normalizeStoredMeta(stored)).toEqual(DEFAULTS)
  })

  it('drops keys the schema does not know', () => {
    const meta = normalizeStoredMeta({ templateId: 'minimal', retiredSetting: true })
    expect(meta).not.toHaveProperty('retiredSetting')
    expect(meta.templateId).toBe('minimal')
  })

  it('gives each read its own sectionOrder array, so one CV reordering cannot move another', () => {
    const a = normalizeStoredMeta({})
    const b = normalizeStoredMeta({})
    expect(a.sectionOrder).toEqual(b.sectionOrder)
    expect(a.sectionOrder).not.toBe(b.sectionOrder)
  })
})

describe('checkStoredData', () => {
  it('returns the stored object itself, unchanged, when it is valid', () => {
    const stored = { basics: { name: 'Ada', profiles: [{ id: 'p1', url: 'https://x' }] }, work: [] }
    expect(checkStoredData(stored)).toBe(stored)
    expect(warn).not.toHaveBeenCalled()
  })

  it('returns invalid data as stored rather than a stripped copy, and logs the paths', () => {
    // Autosave sends `data` whole, so handing the editor a Zod-cleaned copy
    // would delete whatever the parse dropped on the next keystroke.
    const stored = { basics: { name: 42 }, work: 'not a list', unknownSection: [{ a: 1 }] }

    const data = checkStoredData(stored, 'r9')

    expect(data).toBe(stored)
    expect(warn).toHaveBeenCalledTimes(1)
    const message = String(warn.mock.calls[0].join(' '))
    expect(message).toContain('r9')
    expect(message).toContain('basics.name')
    expect(message).toContain('work')
    expect(message).not.toContain('42')
  })

  it('logs array positions as [] so a log line never grows with the CV', () => {
    checkStoredData({ work: [{}, {}, { name: 7 }] }, 'r2')
    expect(String(warn.mock.calls[0].join(' '))).toContain('work.[].name')
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an array', [1]],
  ])('returns an empty object for %s', (_label, stored) => {
    expect(checkStoredData(stored)).toEqual({})
  })
})

describe('normalizeStoredResume', () => {
  it('normalizes meta, checks data, keeps every other field, and does not mutate the document', () => {
    const doc = {
      _id: 'r1',
      title: 'CV',
      userId: 'u1',
      pendingApprovals: ['x'],
      data: { basics: { name: 'Ada' } },
      meta: { templateId: 'executive' },
    }
    const before = structuredClone(doc)

    const out = normalizeStoredResume(doc)

    expect(out).toEqual({ ...doc, meta: { ...DEFAULTS, templateId: 'executive' } })
    expect(out.data).toBe(doc.data)
    expect(doc).toEqual(before)
  })

  it('passes null through, for a lookup that found nothing', () => {
    expect(normalizeStoredResume(null)).toBeNull()
  })
})
