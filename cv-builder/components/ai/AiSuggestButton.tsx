// components/ai/AiSuggestButton.tsx
'use client'

import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { Sparkles, Loader2 } from 'lucide-react'
import type { SuggestionField, PipelineResult } from '@/lib/ai/pipeline'
import { Popover } from '@/components/ui/Popover'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { fetchWithTimeout, requestErrorMessage } from '@/lib/fetch-with-timeout'
import { highlightApprovals } from '@/lib/ai/highlight-approvals'
import { apiErrorMessage } from '@/lib/api/client-errors'

// A pending suggestion survives an outside click (see onOpenChange below), so
// without this two instances could each hold an open panel at once: the
// panels overlap, and one Escape press discards both, since each instance
// listens on `document`. At most one instance may hold the slot, from the
// moment it asks for a suggestion until the user uses or dismisses it (or the
// request fails, or the instance unmounts). Claiming at request time, not when
// the result lands, also stops a second field from starting its own request
// while the first is still loading. Every other instance disables its button.
let slotOwner: string | null = null
const slotListeners = new Set<() => void>()

function subscribeSlot(listener: () => void): () => void {
  slotListeners.add(listener)
  return () => slotListeners.delete(listener)
}

function getSlotOwner(): string | null {
  return slotOwner
}

function setSlotOwner(next: string | null) {
  slotOwner = next
  slotListeners.forEach((listener) => listener())
}

function claimSlot(id: string) {
  if (slotOwner !== id) setSlotOwner(id)
}

function releaseSlot(id: string) {
  if (slotOwner === id) setSlotOwner(null)
}

interface AiSuggestButtonProps {
  resumeId: string
  currentValue: string
  context: { jobTitle?: string; company?: string; field: SuggestionField }
  onAccept: (value: string) => void
}

export function AiSuggestButton({ resumeId, currentValue, context, onAccept }: AiSuggestButtonProps) {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PipelineResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const instanceId = useId()
  const owner = useSyncExternalStore(subscribeSlot, getSlotOwner, () => null)
  const blockedByOther = owner !== null && owner !== instanceId

  function clearResult() {
    setResult(null)
    releaseSlot(instanceId)
  }

  // If this field is deleted while it holds the slot, free it; otherwise every
  // other button would stay disabled with no way to recover.
  useEffect(() => () => releaseSlot(instanceId), [instanceId])

  async function handleClick() {
    if (!resumeId || !currentValue.trim() || blockedByOther) return
    claimSlot(instanceId)
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetchWithTimeout(`/api/resumes/${resumeId}/ai-suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: currentValue, ...context }),
      })
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Failed to generate suggestion. Please try again.'))
      setResult(await res.json())
    } catch (err) {
      // An error panel is only a message, not a pending suggestion, so it
      // does not keep other fields locked.
      releaseSlot(instanceId)
      setError(requestErrorMessage(err, 'Failed to generate suggestion. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  function handleAccept() {
    if (result) {
      onAccept(result.suggestion)
      clearResult()
    }
  }

  const open = !!error || !!result

  // A pending suggestion requires an explicit user decision - Popover's own
  // Escape handling still routes through `onOpenChange(false)` below, but
  // that intentionally no-ops for `result` (see comment there), so wire a
  // dedicated Escape dismissal here. Unlike a stray outside click, Escape is
  // an unambiguous, deliberate "close this" gesture with no other purpose in
  // this UI, and matches the Escape-always-closes-overlays convention users
  // already expect from Popover - so it stays a valid way to dismiss a
  // pending suggestion even though outside clicks no longer are.
  useEffect(() => {
    if (!result) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setResult(null)
        releaseSlot(instanceId)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [result, instanceId])

  const disabledReason = blockedByOther
    ? 'Use or dismiss the open AI suggestion first'
    : !loading && !currentValue.trim()
      ? 'Write something in this field first, then ask for an AI suggestion'
      : undefined

  return (
    // A disabled Button has pointer-events-none, so its own title never shows. This wrapper
    // carries the reason it is disabled, so hovering the (inert) button still shows it.
    <span className="inline-flex shrink-0" title={disabledReason}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) return
          // Popover fires this for any outside click (or Escape). The error
          // panel is just a dismissible message, so it can keep closing on
          // an outside click. A pending `result`, though, is a rate-limited,
          // paid AI generation the user hasn't explicitly accepted or
          // dismissed yet - and when `result.pendingApprovals` is non-empty,
          // the hallucination guard requires the user to actually look at
          // and act on it. A stray outside click (e.g. clicking back into
          // the nearby textarea to compare the suggestion against the
          // original text) must not silently discard it. Deliberately do
          // NOT clear `result` here: only the explicit "Use this"/"Dismiss"
          // buttons (which call clearResult, also releasing the one-open-
          // suggestion slot) or the Escape handler above close it.
          setError(null)
        }}
        trigger={
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClick}
            disabled={loading || !currentValue.trim() || !resumeId || blockedByOther}
            title={loading ? 'Generating AI suggestion…' : 'Generate an AI-written suggestion for this field'}
            aria-label={loading ? 'Generating AI suggestion…' : 'Generate an AI-written suggestion for this field'}
          >
            {loading ? (
              <Loader2 aria-hidden="true" data-testid="ai-suggest-loading-icon" className="h-4 w-4 motion-safe:animate-spin" strokeWidth={1.75} />
            ) : (
              <Sparkles aria-hidden="true" data-testid="ai-suggest-icon" className="h-4 w-4" strokeWidth={1.75} />
            )}
          </Button>
        }
      >
        {error && (
          <div
            role="status"
            aria-live="polite"
            className="w-56 rounded-card border border-border-danger bg-surface-danger p-2 shadow-popover"
          >
            <p className="text-xs text-fg-danger">{error}</p>
            <Button size="xs" variant="ghost" className="mt-1" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {result && (
          <div
            role="status"
            aria-live="polite"
            className="flex max-h-[60vh] w-[min(20rem,calc(100vw-2rem))] flex-col overflow-y-auto rounded-card border border-border bg-surface p-3 shadow-popover"
          >
            {result.pendingApprovals.length > 0 && (
              <Badge
                tone="attention"
                className="mb-2 block overflow-visible whitespace-normal text-clip rounded-chip border border-border-attention px-2 py-1"
              >
                Highlighted items were not in your original notes - verify before accepting.
              </Badge>
            )}
            <p className="mb-3 text-sm leading-relaxed text-fg-body">
              {highlightApprovals(result.suggestion, result.pendingApprovals)}
            </p>
            <div className="flex gap-2">
              <Button size="xs" onClick={handleAccept}>
                Use this
              </Button>
              <Button size="xs" variant="ghost" onClick={clearResult}>
                Dismiss
              </Button>
            </div>
          </div>
        )}
      </Popover>
    </span>
  )
}
