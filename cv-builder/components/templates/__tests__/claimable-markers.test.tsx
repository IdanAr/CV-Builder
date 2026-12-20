// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { ClassicTemplate } from '../ClassicTemplate'
import { ExecutiveTemplate } from '../ExecutiveTemplate'
import { MinimalTemplate } from '../MinimalTemplate'
import { ModernTemplate } from '../ModernTemplate'
import { SidebarTemplate } from '../SidebarTemplate'
import { ResumeMetaSchema, type ResumeData } from '@/lib/schemas/resume.zod'
import { claimTargets } from '@/lib/claims/locate'

const data: ResumeData = {
  basics: { name: 'Jane', summary: 'Works in **B2B**' },
  work: [
    { name: 'Acme', position: 'Dev', summary: 'role summary', highlights: ['one', ''] },
    { name: 'Globex', roles: [{ id: 'r', position: 'Lead', highlights: ['two'] }] },
  ],
  volunteer: [{ organization: 'Org', highlights: ['not claimable'] }],
  projects: [{ name: 'P', highlights: ['not claimable'] }],
}

const TEMPLATES = { ClassicTemplate, ExecutiveTemplate, MinimalTemplate, ModernTemplate, SidebarTemplate }

// The review bar finds a claim in the data, the highlight layer finds it in the
// rendered page, and they meet by position. A template that skips a marker, or
// marks something else, would highlight the wrong line.
describe('data-pv-claimable markers', () => {
  for (const [name, Template] of Object.entries(TEMPLATES)) {
    for (const layout of ['single-column', 'two-column'] as const) {
      for (const column of ['left', 'right'] as const) {
        it(`${name} marks exactly the summary and the work bullets (${layout}, work ${column})`, () => {
          const meta = ResumeMetaSchema.parse({
            layout,
            columnAssignment: { work: column },
            sectionOrder: ['projects', 'work', 'volunteer'],
          })
          const { container } = render(<Template data={data} meta={meta} />)
          const texts = (kind: string) =>
            Array.from(container.querySelectorAll(`[data-pv-claimable="${kind}"]`)).map((el) =>
              (el.textContent ?? '').replace(/^•\s*/, '')
            )
          const targets = claimTargets(data)
          expect(texts('summary')).toHaveLength(1)
          expect(texts('summary')[0]).toContain(targets[0].text)
          expect(texts('bullet')).toEqual(targets.slice(1).map((t) => t.text))
        })
      }
    }
  }
})
