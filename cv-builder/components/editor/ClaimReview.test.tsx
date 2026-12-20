// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, waitFor, cleanup, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { ClaimReviewBar } from './ClaimReviewBar'
import { ClaimHighlights } from './ClaimHighlights'
import { useClaimReview } from './use-claim-review'
import { useResumeEditorStore } from '@/lib/stores/resume-editor.store'
import { useToastStore } from '@/lib/stores/toast.store'
import { focusClaimField } from '@/lib/claims/focus-field'
import { ResumeMetaSchema, type ResumeData } from '@/lib/schemas/resume.zod'
import { ClassicTemplate } from '@/components/templates/ClassicTemplate'

const meta = ResumeMetaSchema.parse({})
const DATA: ResumeData = {
  basics: { summary: 'Decisions across **B2B** and SaaS environments.' },
  work: [{ name: 'SAS Israel', highlights: ['Led SaaS rollout', 'Cut costs 40%'] }],
  skills: [{ name: 'Sales', keywords: ['B2B'] }],
}

const fetchMock = vi.fn()
const savedLists = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).pendingApprovals)
const setSummary = (summary: string) =>
  act(() => useResumeEditorStore.getState().setSectionData('basics', { summary }))

function Harness({ claims, onEdit = () => {} }: { claims: string[]; onEdit?: (raw?: string) => void }) {
  const review = useClaimReview('r1', claims, DATA)
  const data = useResumeEditorStore((s) => s.data)
  const inner = useRef<HTMLDivElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  return (
    <>
      <ClaimReviewBar review={review} onEdit={() => onEdit(review.targets[0]?.raw)} />
      <div ref={wrapper}>
        <div ref={inner}><ClassicTemplate data={data} meta={meta} /></div>
        <ClaimHighlights innerRef={inner} wrapperRef={wrapper} scale={1} data={data} meta={meta} review={review} />
      </div>
    </>
  )
}

const bar = () => screen.getByRole('region', { name: 'AI claims to check' })
const noBar = () => expect(screen.queryByRole('region', { name: 'AI claims to check' })).not.toBeInTheDocument()
const marks = () => screen.queryAllByRole('button', { name: /^Review AI claim/ })
const confirmButton = () => within(bar()).getByRole('button', { name: /^(It's true|Clear)/ })

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  // jsdom has no layout: one box per range is enough to draw a highlight.
  Range.prototype.getClientRects = function () {
    return [{ top: 10, left: 20, width: 30, height: 12 }] as unknown as DOMRectList
  }
  Element.prototype.scrollIntoView = vi.fn()
  useToastStore.setState({ toasts: [] })
  useResumeEditorStore.getState().hydrate('r1', 'CV', DATA, meta)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('claims review', () => {
  it('stays out of the way when nothing was flagged', () => {
    render(<Harness claims={[]} />)
    noBar()
    expect(marks()).toHaveLength(0)
  })

  it('shows the claim as the CV writes it, and where it is', () => {
    render(<Harness claims={['b2b', 'saas']} />)
    expect(bar()).toHaveTextContent('1 of 2 AI claims to check')
    expect(bar()).toHaveTextContent('B2B in Summary')
  })

  it('counts the other places a claim appears, and steps round the list', async () => {
    render(<Harness claims={['b2b', 'saas']} />)
    await userEvent.click(screen.getByRole('button', { name: 'Next claim' }))
    expect(bar()).toHaveTextContent('2 of 2 AI claims to check')
    expect(bar()).toHaveTextContent('SaaS in Summary and 1 more place')
    await userEvent.click(screen.getByRole('button', { name: 'Next claim' }))
    expect(bar()).toHaveTextContent('B2B in Summary')
  })

  it('confirms one claim at a time and saves what is left', async () => {
    render(<Harness claims={['b2b', 'saas']} />)
    await userEvent.click(confirmButton())
    await waitFor(() => expect(bar()).toHaveTextContent('1 AI claim to check'))
    expect(bar()).toHaveTextContent('SaaS')
    expect(confirmButton()).toHaveFocus()

    await userEvent.click(confirmButton())
    await waitFor(noBar)
    expect(savedLists()).toEqual([['saas'], []])
    expect(useToastStore.getState().toasts[0].message).toBe('All AI claims checked')
  })

  it('keeps the claim listed when saving fails', async () => {
    fetchMock.mockResolvedValue({ ok: false })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Harness claims={['b2b']} />)
    await userEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save that. Try again.')
    expect(bar()).toHaveTextContent('B2B')

    fetchMock.mockResolvedValue({ ok: true })
    await userEvent.click(confirmButton())
    await waitFor(noBar)
  })

  it('clears a claim the user edits out, saves that, and brings it back on undo', async () => {
    vi.useFakeTimers()
    render(<Harness claims={['b2b', 'saas']} />)
    setSummary('Decisions across SaaS environments.')
    expect(bar()).toHaveTextContent('1 AI claim to check')
    expect(fetchMock).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(savedLists()).toEqual([['saas']])

    act(() => useResumeEditorStore.getState().undo())
    expect(bar()).toHaveTextContent('1 of 2 AI claims to check')
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(savedLists()).toEqual([['saas'], ['b2b', 'saas']])
  })

  it('saves an edited-out claim when the user leaves before the delay is up', async () => {
    const { unmount } = render(<Harness claims={['b2b', 'saas']} />)
    setSummary('Decisions across SaaS environments.')
    unmount()
    await waitFor(() => expect(savedLists()).toEqual([['saas']]))
  })

  it('never drops a claim by itself that was already missing when the CV opened', async () => {
    render(<Harness claims={['kubernetes']} />)
    expect(bar()).toHaveTextContent('kubernetes not found in your summary or work bullets')
    expect(screen.queryByRole('button', { name: 'Edit text' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear kubernetes' }))
    await waitFor(noBar)
  })

  it('does not treat an unhydrated store as edited-out text', () => {
    useResumeEditorStore.setState({ resumeId: 'another', data: {} })
    render(<Harness claims={['b2b']} />)
    expect(bar()).toHaveTextContent('B2B in Summary')
  })

  it('highlights the flagged words only where AI may have written them', () => {
    render(<Harness claims={['b2b', 'saas', '40%']} />)
    // B2B in Skills is the user's own and is left alone.
    expect(marks().map((m) => m.getAttribute('aria-label'))).toEqual([
      'Review AI claim: b2b',
      'Review AI claim: saas',
      'Review AI claim: saas',
      'Review AI claim: 40%',
    ])
  })

  it('selects a claim from its highlight and edits the occurrence that was clicked', () => {
    const onEdit = vi.fn()
    render(<Harness claims={['b2b', 'saas']} onEdit={onEdit} />)
    fireEvent.click(marks()[2])
    expect(bar()).toHaveTextContent('SaaS in SAS Israel and 1 more place')
    expect(marks()[2]).toHaveAttribute('data-active', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(onEdit).toHaveBeenCalledWith('Led SaaS rollout')
  })

  it('scrolls to the place the bar names, not just the first match on the page', async () => {
    render(<Harness claims={['saas']} />)
    fireEvent.click(marks()[1])
    await userEvent.click(within(bar()).getByRole('button', { name: 'SaaS' }))
    const scrolled = vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0] as HTMLElement
    expect(scrolled).toBe(marks()[1])
  })

  it('removes a highlight once its claim is confirmed, and scrolls to the next', async () => {
    render(<Harness claims={['b2b', '40%']} />)
    await userEvent.click(confirmButton())
    await waitFor(() => expect(marks()).toHaveLength(1))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })
})

describe('focusClaimField', () => {
  it('waits for the field to appear, then selects the phrase in it', async () => {
    render(<div id="editor-panel-edit" />)
    focusClaimField('Across **B2B** firms', 'b2b')
    const field = document.createElement('textarea')
    field.value = 'Across **B2B** firms'
    document.getElementById('editor-panel-edit')!.append(field)
    await waitFor(() => expect(field).toHaveFocus())
    expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe('B2B')
  })
})
