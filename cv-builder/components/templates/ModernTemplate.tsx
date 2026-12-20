'use client'
import React from 'react'
import type { TemplateProps } from './ClassicTemplate'
import { renderCustomSection } from './renderCustomSection'
import { RichText } from './RichText'
import { getColumnSide } from '@/lib/get-column-side'
import { resolveSectionOrder } from '@/lib/sections'
import { formatDateRange } from '@/lib/format-date'
import { resolveProfiles } from '@/lib/basics-profiles'
import { resolveWorkRoles, resolveEducationRoles } from '@/lib/roles'
import { webFontFamily } from '@/lib/fonts/families'
import { MODERN_TOKENS as T, px } from '@/lib/design/tokens'
import type { ResumeData } from '@/lib/schemas/resume.zod'
import { pts, resolveFontScale } from '@/lib/design/font-scale'

type Basics = NonNullable<ResumeData['basics']>

function rt(text: string | undefined | null): React.ReactNode {
  return <RichText text={text} />
}

function buildContactLine(basics: Basics): React.ReactNode {
  const eu = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)
  const parts: React.ReactNode[] = []
  if (basics.email) parts.push(<a key="em" href={`mailto:${basics.email}`} style={{ color: 'inherit', textDecoration: 'none' }}>{basics.email}</a>)
  if (basics.phone) parts.push(basics.phone)
  for (const profile of resolveProfiles(basics)) {
    if (!profile.url) continue
    parts.push(<a key={profile.id} href={eu(profile.url)} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>{profile.label || profile.url}</a>)
  }
  const loc = [basics.location?.city, basics.location?.region].filter(Boolean).join(', ')
  if (loc) parts.push(loc)
  return parts.flatMap((p, i) => (i < parts.length - 1 ? [p, ' · '] : [p]))
}

function ModernTemplateImpl({ data, meta }: TemplateProps) {
  const { basics = {} } = data
  const scale = resolveFontScale(meta)
  const sz = (pt: number) => pts(pt, scale)
  const pad = meta.pageMargins * 96
  const sectionOrder = resolveSectionOrder(meta)

  const page: React.CSSProperties = {
    fontFamily: webFontFamily(meta.fontFamily),
    fontSize: sz(11),
    lineHeight: meta.lineSpacing,
    background: '#fff',
    color: '#000',
    width: '794px',
    minHeight: '1123px',
    boxSizing: 'border-box',
  }

  const sectionTitle: React.CSSProperties = {
    fontFamily: webFontFamily(meta.headerFontFamily),
    fontSize: sz(T.sectionTitleSize),
    fontWeight: 700,
    color: meta.accentColor,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    marginTop: px(T.sectionTitleMarginTop),
    marginBottom: px(T.sectionTitleMarginBottom),
  }

  function renderSection(section: string): React.ReactNode {
    if (section.startsWith('custom:')) {
      const id = section.slice(7)
      const cs = data.customSections?.find((s) => s.id === id)
      if (!cs) return null
      return renderCustomSection(cs, { sectionTitle, accentColor: meta.accentColor, fontScale: scale }, section)
    }
    switch (section) {
      case 'work': {
        const work = data.work ?? []
        if (!work.length) return null
        return (
          <div key="work" data-pv-section="work">
            <div style={sectionTitle}>Work Experience</div>
            {work.map((job, i) => {
              const roles = resolveWorkRoles(job)
              return (
                <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.entryMarginBottom) }}>
                  <strong style={{ fontSize: sz(11) }}>{job.name}</strong>
                  {roles.map((role, ri) => (
                    <div key={role.id ?? ri} style={{ marginTop: ri === 0 ? 0 : '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ color: meta.accentColor, fontWeight: 500, fontSize: sz(10.5) }}>{role.position}</span>
                        <span style={{ fontSize: sz(10), color: '#666' }}>
                          {formatDateRange(role.startDate, role.endDate)}
                        </span>
                      </div>
                      {role.summary && <div style={{ fontSize: sz(10), marginTop: '3px' }}>{rt(role.summary)}</div>}
                      {(role.highlights ?? []).length > 0 && (
                        <ul style={{ margin: '4px 0 0', paddingLeft: px(T.bulletIndent), fontSize: sz(10), listStyleType: 'disc' }}>
                          {(role.highlights ?? []).map((h, hi) => <li key={hi} data-pv-claimable="bullet">{rt(h)}</li>)}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )
      }
      case 'education': {
        const education = data.education ?? []
        if (!education.length) return null
        return (
          <div key="education" data-pv-section="education">
            <div style={sectionTitle}>Education</div>
            {education.map((edu, i) => {
              const roles = resolveEducationRoles(edu)
              return (
                <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.eduMarginBottom) }}>
                  <strong>{edu.institution}</strong>
                  {roles.map((role, ri) => (
                    <div key={role.id ?? ri} style={{ marginTop: ri === 0 ? 0 : '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ fontSize: sz(10.5) }}>{[role.studyType, role.area].filter(Boolean).join(' in ')}</span>
                        <span style={{ fontSize: sz(10), color: '#666' }}>
                          {formatDateRange(role.startDate, role.endDate)}
                        </span>
                      </div>
                      {role.score && <div style={{ fontSize: sz(10), color: '#666' }}>Score: {role.score}</div>}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )
      }
      case 'skills': {
        const skills = data.skills ?? []
        if (!skills.length) return null
        return (
          <div key="skills" data-pv-section="skills">
            <div style={sectionTitle}>Skills</div>
            <div style={{ fontSize: sz(10), lineHeight: 1.7 }}>
              {skills.map((s, i) => (
                <div key={i} data-pv-entry={i} style={{ display: 'flex', gap: '16px', marginBottom: '2px' }}>
                  <div style={{ minWidth: '130px', fontWeight: 600, whiteSpace: 'normal' }}>
                    {s.name}
                    {s.level && <span style={{ fontWeight: 400, color: '#666' }}> · {s.level}</span>}
                  </div>
                  {(s.keywords ?? []).length > 0 && (
                    <div style={{ color: '#444', flex: 1 }}>{(s.keywords ?? []).join(', ')}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      }
      case 'languages': {
        const langs = data.languages ?? []
        if (!langs.length) return null
        return (
          <div key="languages" data-pv-section="languages">
            <div style={sectionTitle}>Languages</div>
            <div style={{ fontSize: sz(10), lineHeight: 1.8 }}>
              {langs.map((l, i) => (
                <div key={i} data-pv-entry={i}>
                  <strong>{l.language}</strong>
                  {l.fluency && <span style={{ color: '#666' }}> - {l.fluency}</span>}
                </div>
              ))}
            </div>
          </div>
        )
      }
      case 'volunteer': {
        const vol = data.volunteer ?? []
        if (!vol.length) return null
        return (
          <div key="volunteer" data-pv-section="volunteer">
            <div style={sectionTitle}>Volunteer</div>
            {vol.map((v, i) => (
              <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.eduMarginBottom) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong>{v.organization}</strong>
                  <span style={{ fontSize: sz(10), color: '#666' }}>
                    {formatDateRange(v.startDate, v.endDate)}
                  </span>
                </div>
                <div style={{ color: meta.accentColor, fontWeight: 500, fontSize: sz(10.5) }}>{v.position}</div>
                {v.summary && <div style={{ fontSize: sz(10), marginTop: '3px' }}>{rt(v.summary)}</div>}
                {(v.highlights ?? []).length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: px(T.bulletIndent), fontSize: sz(10), listStyleType: 'disc' }}>
                    {(v.highlights ?? []).map((h, hi) => <li key={hi}>{rt(h)}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )
      }
      case 'certificates': {
        const certificates = data.certificates ?? []
        if (!certificates.length) return null
        return (
          <div key="certificates" data-pv-section="certificates">
            <div style={sectionTitle}>Certifications</div>
            {certificates.map((c, i) => (
              <div key={i} data-pv-entry={i} style={{ marginBottom: '6px', fontSize: sz(10) }}>
                <strong>{c.name}</strong>
                {c.issuer && <span style={{ color: '#666' }}> - {c.issuer}</span>}
                {c.date && <span style={{ color: '#666' }}>  ·  {c.date}</span>}
              </div>
            ))}
          </div>
        )
      }
      case 'awards': {
        const awards = data.awards ?? []
        if (!awards.length) return null
        return (
          <div key="awards" data-pv-section="awards">
            <div style={sectionTitle}>Awards</div>
            {awards.map((a, i) => (
              <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.eduMarginBottom) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong>{a.title}</strong>
                  <span style={{ fontSize: sz(10), color: '#666' }}>{a.date}</span>
                </div>
                {a.awarder && <div style={{ fontSize: sz(10), color: '#666' }}>{a.awarder}</div>}
                {a.summary && <div style={{ fontSize: sz(10) }}>{a.summary}</div>}
              </div>
            ))}
          </div>
        )
      }
      case 'publications': {
        const publications = data.publications ?? []
        if (!publications.length) return null
        return (
          <div key="publications" data-pv-section="publications">
            <div style={sectionTitle}>Publications</div>
            {publications.map((p, i) => (
              <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.eduMarginBottom) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong>{p.name}</strong>
                  <span style={{ fontSize: sz(10), color: '#666' }}>{p.releaseDate}</span>
                </div>
                {p.publisher && <div style={{ fontSize: sz(10), color: '#666' }}>{p.publisher}</div>}
                {p.summary && <div style={{ fontSize: sz(10) }}>{p.summary}</div>}
              </div>
            ))}
          </div>
        )
      }
      case 'interests': {
        const interests = data.interests ?? []
        if (!interests.length) return null
        return (
          <div key="interests" data-pv-section="interests">
            <div style={sectionTitle}>Interests</div>
            <div style={{ fontSize: sz(10) }}>
              {interests.map((int, i) => (
                <div key={i} data-pv-entry={i} style={{ display: 'inline' }}>
                  <strong>{int.name}</strong>
                  {(int.keywords ?? []).length > 0 && <span style={{ color: '#555' }}>: {(int.keywords ?? []).join(', ')}</span>}
                  {i < interests.length - 1 && '  |  '}
                </div>
              ))}
            </div>
          </div>
        )
      }
      case 'projects': {
        const projects = data.projects ?? []
        if (!projects.length) return null
        return (
          <div key="projects" data-pv-section="projects">
            <div style={sectionTitle}>Projects</div>
            {projects.map((p, i) => (
              <div key={i} data-pv-entry={i} style={{ marginBottom: px(T.projectMarginBottom) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong>{p.name}</strong>
                  <span style={{ fontSize: sz(10), color: '#666' }}>
                    {formatDateRange(p.startDate, p.endDate)}
                  </span>
                </div>
                {p.description && <div style={{ fontSize: sz(10), marginTop: '3px' }}>{rt(p.description)}</div>}
                {(p.highlights ?? []).length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: px(T.bulletIndent), fontSize: sz(10), listStyleType: 'disc' }}>
                    {(p.highlights ?? []).map((h, hi) => <li key={hi}>{rt(h)}</li>)}
                  </ul>
                )}
                {(p.keywords ?? []).length > 0 && (
                  <div style={{ fontSize: sz(10), color: '#666', marginTop: '2px' }}>{(p.keywords ?? []).join(', ')}</div>
                )}
              </div>
            ))}
          </div>
        )
      }
      default:
        return null
    }
  }

  const body = (
    <div style={{ padding: `${pad}px` }}>
      {basics.summary && (
        <div data-pv-claimable="summary" style={{ marginBottom: px(T.summaryMarginBottom), fontSize: sz(10), color: '#444' }}>{rt(basics.summary)}</div>
      )}
      {sectionOrder.map((s) => (
        <React.Fragment key={s}>{renderSection(s)}</React.Fragment>
      ))}
    </div>
  )

  if (meta.layout === 'two-column') {
    const ca = meta.columnAssignment ?? {}
    const leftSections = sectionOrder.filter((s) => getColumnSide(s, ca) === 'left')
    const rightSections = sectionOrder.filter((s) => getColumnSide(s, ca) === 'right')
    return (
      <div style={page}>
        <div style={{ background: meta.primaryColor, color: '#fff', padding: `${pad}px ${pad}px ${pad * 0.75}px` }}>
          <div style={{ fontFamily: webFontFamily(meta.headerFontFamily), fontSize: sz(T.nameSize), fontWeight: 700 }}>{basics.name}</div>
          {basics.label && <div style={{ fontSize: sz(T.labelSize), opacity: 0.85, marginTop: '2px' }}>{basics.label}</div>}
          <div style={{ fontSize: sz(T.contactSize), opacity: 0.75, marginTop: '4px' }}>
            {buildContactLine(basics)}
          </div>
        </div>
        <div style={{ padding: `${pad}px` }}>
          {basics.summary && (
            <div data-pv-claimable="summary" style={{ marginBottom: px(T.summaryMarginBottom), fontSize: sz(10), color: '#444' }}>{rt(basics.summary)}</div>
          )}
          <div style={{ display: 'flex', gap: '24px' }}>
            <div style={{ flex: '0 0 58%' }}>{leftSections.map((s) => (
              <React.Fragment key={s}>{renderSection(s)}</React.Fragment>
            ))}</div>
            <div style={{ flex: 1 }}>{rightSections.map((s) => (
              <React.Fragment key={s}>{renderSection(s)}</React.Fragment>
            ))}</div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={page}>
      <div style={{ background: meta.primaryColor, color: '#fff', padding: `${pad}px ${pad}px ${pad * 0.75}px` }}>
        <div style={{ fontFamily: webFontFamily(meta.headerFontFamily), fontSize: sz(T.nameSize), fontWeight: 700 }}>{basics.name}</div>
        {basics.label && <div style={{ fontSize: sz(T.labelSize), opacity: 0.85, marginTop: '2px' }}>{basics.label}</div>}
        <div style={{ fontSize: sz(T.contactSize), opacity: 0.75, marginTop: '4px' }}>
          {buildContactLine(basics)}
        </div>
      </div>
      {body}
    </div>
  )
}

// Memoized because the live preview is mounted unconditionally by EditorShell
// and PreviewTab subscribes to the raw store, so PreviewTab's body re-runs on
// every keystroke. The props below are the *debounced* values and are
// referentially stable between ticks — but a plain function component
// re-executes whenever its parent renders, regardless of prop identity. So
// without this the 300ms debounce only delayed *what was displayed*; it
// skipped none of the work (rich-text parsing, date formatting, role and
// profile resolution and section ordering across the whole résumé, then a
// full JSX build and diff), on the main thread, per keypress.
export const ModernTemplate = React.memo(ModernTemplateImpl)
ModernTemplate.displayName = 'ModernTemplate'
