// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiSuggestButton } from './AiSuggestButton'

function jsonResponse(body: unknown) {
  return { ok: true, json: async () => body }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AiSuggestButton', () => {
  it('renders the Sparkles icon rather than a raw emoji', () => {
    render(
      <AiSuggestButton
        resumeId="r1"
        currentValue="Some notes"
        context={{ field: 'summary' }}
        onAccept={() => {}}
      />
    )
    expect(screen.getByTestId('ai-suggest-icon')).toBeInTheDocument()
    expect(screen.queryByText('✨')).not.toBeInTheDocument()
  })

  it('is a borderless ghost icon button that keeps the 40px touch floor below sm', () => {
    render(
      <AiSuggestButton resumeId="r1" currentValue="Some notes" context={{ field: 'summary' }} onAccept={() => {}} />
    )
    const btn = screen.getByRole('button', { name: /ai-written suggestion/i })
    const classes = btn.className.split(/\s+/)
    expect(classes).not.toContain('border')
    expect(classes).toContain('max-sm:h-10')
    expect(classes).toContain('max-sm:w-10')
  })

  it('gives the button a title/aria-label that clearly conveys AI involvement', () => {
    render(
      <AiSuggestButton
        resumeId="r1"
        currentValue="Some notes"
        context={{ field: 'summary' }}
        onAccept={() => {}}
      />
    )
    const button = screen.getByRole('button')
    expect(button.getAttribute('title')).toMatch(/AI/i)
    expect(button.getAttribute('aria-label')).toMatch(/AI/i)
  })

  it('explains on a wrapper why an empty field disables the button (a disabled button shows no tooltip)', () => {
    render(
      <AiSuggestButton resumeId="r1" currentValue="  " context={{ field: 'summary' }} onAccept={() => {}} />
    )
    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    expect(button.parentElement?.getAttribute('title')).toMatch(/write something/i)
  })

  it('swaps to a spinning loading icon while a suggestion is being generated, keeping the AI-labeled affordance', async () => {
    let resolveFetch: (v: unknown) => void = () => {}
    const fetchMock = vi.fn().mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFetch = resolve
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(
      <AiSuggestButton
        resumeId="r1"
        currentValue="Some notes"
        context={{ field: 'summary' }}
        onAccept={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('button'))

    await waitFor(() => expect(screen.getByTestId('ai-suggest-loading-icon')).toBeInTheDocument())
    expect(screen.queryByTestId('ai-suggest-icon')).not.toBeInTheDocument()
    expect(screen.getByRole('button').getAttribute('aria-label')).toMatch(/AI/i)

    resolveFetch(jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] }))
    await waitFor(() => expect(screen.getByTestId('ai-suggest-icon')).toBeInTheDocument())
  })

  it('clamps the suggestion popover width to the viewport instead of a fixed w-80', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(
      <AiSuggestButton
        resumeId="r1"
        currentValue="Some notes"
        context={{ field: 'summary' }}
        onAccept={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('button'))

    const panel = await screen.findByText('Use this').then((btn) => btn.closest('[role="status"]') as HTMLElement)

    // Must not rely on a bare fixed width (w-80 = 320px) with no upper bound
    // relative to the viewport — that clips in narrow sidebar columns.
    expect(panel.className).not.toMatch(/(^|\s)w-80(\s|$)/)
    // Width must be clamped against the viewport so it can never exceed it.
    expect(panel.className).toMatch(/w-\[min\(20rem,calc\(100vw-2rem\)\)\]/)
  })

  it('caps the suggestion panel height and makes it internally scrollable', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ suggestion: 'A '.repeat(500), pendingApprovals: [] })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(
      <AiSuggestButton
        resumeId="r1"
        currentValue="Some notes"
        context={{ field: 'summary' }}
        onAccept={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('button'))

    const panel = await screen.findByText('Use this').then((btn) => btn.closest('[role="status"]') as HTMLElement)

    // A long suggestion must never be cut off with no way to read the rest.
    expect(panel.className).toMatch(/max-h-\[60vh\]/)
    expect(panel.className).toMatch(/overflow-y-auto/)
  })

  it('renders the suggestion panel via a fixed-position portal so it cannot be clipped by a scrollable ancestor', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(
      <div style={{ overflow: 'hidden', height: '10px' }}>
        <AiSuggestButton
          resumeId="r1"
          currentValue="Some notes"
          context={{ field: 'summary' }}
          onAccept={() => {}}
        />
      </div>
    )
    fireEvent.click(screen.getByRole('button'))

    const panel = await screen.findByText('Use this').then((btn) => btn.closest('[role="status"]') as HTMLElement)
    // Portaled straight onto document.body, outside the clipping ancestor.
    expect(panel.closest('div[style*="overflow: hidden"]')).toBeNull()
    expect(panel.closest('body')).toBe(document.body)
  })

  describe('outside-click handling for a pending suggestion', () => {
    it('does not discard a pending suggestion on an outside click; only "Use this" or "Dismiss" do', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] })
      )
      vi.stubGlobal('fetch', fetchMock)

      render(
        <AiSuggestButton
          resumeId="r1"
          currentValue="Some notes"
          context={{ field: 'summary' }}
          onAccept={() => {}}
        />
      )
      fireEvent.click(screen.getByRole('button'))
      await screen.findByText('Use this')

      // A stray outside click — e.g. the user clicking back into a nearby
      // textarea to compare the suggestion against their original text —
      // must not silently discard the generated (rate-limited, paid)
      // suggestion. Driven with userEvent because dismissal listens for
      // `pointerdown`: a bare fireEvent.mouseDown reaches nothing, which would
      // make this test pass without ever exercising the dismissal path it
      // exists to guard.
      await userEvent.click(document.body)

      expect(screen.getByText('A suggestion')).toBeInTheDocument()
      expect(screen.getByText('Use this')).toBeInTheDocument()

      // The explicit Dismiss action must still close it.
      fireEvent.click(screen.getByText('Dismiss'))
      expect(screen.queryByText('A suggestion')).not.toBeInTheDocument()
    })

    it('still clears the pending suggestion when "Use this" is clicked, and calls onAccept', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] })
      )
      vi.stubGlobal('fetch', fetchMock)
      const onAccept = vi.fn()

      render(
        <AiSuggestButton
          resumeId="r1"
          currentValue="Some notes"
          context={{ field: 'summary' }}
          onAccept={onAccept}
        />
      )
      fireEvent.click(screen.getByRole('button'))
      await screen.findByText('Use this')

      fireEvent.click(screen.getByText('Use this'))

      expect(onAccept).toHaveBeenCalledWith('A suggestion')
      expect(screen.queryByText('A suggestion')).not.toBeInTheDocument()
    })

    it('still clears a pending suggestion on Escape (a deliberate, explicit dismiss gesture)', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        jsonResponse({ suggestion: 'A suggestion', pendingApprovals: [] })
      )
      vi.stubGlobal('fetch', fetchMock)

      render(
        <AiSuggestButton
          resumeId="r1"
          currentValue="Some notes"
          context={{ field: 'summary' }}
          onAccept={() => {}}
        />
      )
      fireEvent.click(screen.getByRole('button'))
      await screen.findByText('Use this')

      fireEvent.keyDown(document, { key: 'Escape' })

      expect(screen.queryByText('A suggestion')).not.toBeInTheDocument()
    })

    it('still clears an error on an outside click (errors remain dismissible that way)', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Rate limited' }),
      })
      vi.stubGlobal('fetch', fetchMock)

      render(
        <AiSuggestButton
          resumeId="r1"
          currentValue="Some notes"
          context={{ field: 'summary' }}
          onAccept={() => {}}
        />
      )
      fireEvent.click(screen.getByRole('button'))
      await screen.findByText('Rate limited')

      await userEvent.click(document.body)

      expect(screen.queryByText('Rate limited')).not.toBeInTheDocument()
    })
  })

  // A pending suggestion survives an outside click (see above), so two
  // instances could otherwise each hold an open panel at once: the panels
  // overlap, and one Escape press would discard both, since each instance
  // listens on `document`. Only one instance may hold the slot at a time.
  describe('one open suggestion across instances', () => {
    const SUGGEST = /generate an ai-written suggestion/i

    function renderTwo() {
      render(
        <>
          <AiSuggestButton resumeId="r1" currentValue="Notes A" context={{ field: 'summary' }} onAccept={() => {}} />
          <AiSuggestButton resumeId="r1" currentValue="Notes B" context={{ field: 'summary' }} onAccept={() => {}} />
        </>
      )
      const [a, b] = screen.getAllByRole('button', { name: SUGGEST })
      return { a, b }
    }

    async function openSuggestionOnA() {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(jsonResponse({ suggestion: 'Suggestion A', pendingApprovals: [] }))
      )
      const buttons = renderTwo()
      fireEvent.click(buttons.a)
      await screen.findByText('Suggestion A')
      return buttons
    }

    it('disables the other instance while one holds an open suggestion, and says why on its wrapper', async () => {
      const { b } = await openSuggestionOnA()

      expect(b).toBeDisabled()
      expect(b.parentElement?.getAttribute('title')).toMatch(/use or dismiss the open ai suggestion first/i)
    })

    it('re-enables the other instance after Dismiss', async () => {
      const { b } = await openSuggestionOnA()

      fireEvent.click(screen.getByText('Dismiss'))

      expect(b).not.toBeDisabled()
    })

    it('re-enables the other instance after "Use this"', async () => {
      const { b } = await openSuggestionOnA()

      fireEvent.click(screen.getByText('Use this'))

      expect(b).not.toBeDisabled()
    })

    it('re-enables the other instance after Escape', async () => {
      const { b } = await openSuggestionOnA()

      fireEvent.keyDown(document, { key: 'Escape' })

      expect(screen.queryByText('Suggestion A')).not.toBeInTheDocument()
      expect(b).not.toBeDisabled()
    })

    it('lets the owning instance ask again while its own suggestion is open', async () => {
      const { a } = await openSuggestionOnA()

      expect(a).not.toBeDisabled()
    })

    it('releases the slot when the owning instance unmounts (its field was deleted)', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(jsonResponse({ suggestion: 'Suggestion A', pendingApprovals: [] }))
      )
      function Harness({ showA }: { showA: boolean }) {
        return (
          <>
            {showA && (
              <AiSuggestButton resumeId="r1" currentValue="Notes A" context={{ field: 'summary' }} onAccept={() => {}} />
            )}
            <AiSuggestButton resumeId="r1" currentValue="Notes B" context={{ field: 'summary' }} onAccept={() => {}} />
          </>
        )
      }
      const { rerender } = render(<Harness showA />)
      fireEvent.click(screen.getAllByRole('button', { name: SUGGEST })[0])
      await screen.findByText('Suggestion A')

      rerender(<Harness showA={false} />)

      expect(screen.getByRole('button', { name: SUGGEST })).not.toBeDisabled()
    })

    it('disables the other instance while a request is still in flight, so two panels cannot open', async () => {
      let resolveFetch: (value: unknown) => void = () => {}
      vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(new Promise((resolve) => { resolveFetch = resolve })))
      const { a, b } = renderTwo()

      fireEvent.click(a)

      expect(b).toBeDisabled()
      resolveFetch(jsonResponse({ suggestion: 'Suggestion A', pendingApprovals: [] }))
      await screen.findByText('Suggestion A')
    })

    it('releases the slot when the request fails, since an error panel is not a pending suggestion', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Rate limited' }) }))
      const { a, b } = renderTwo()

      fireEvent.click(a)
      await screen.findByText('Rate limited')

      expect(b).not.toBeDisabled()
    })
  })
})
