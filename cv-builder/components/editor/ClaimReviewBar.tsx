'use client'

import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import type { ClaimReview } from './use-claim-review'

const EXPLANATION =
  'AI added this while tailoring the CV, and it was not in your original wording. Check that it is true before you send the CV.'

function countLabel(position: number, total: number): string {
  return total === 1 ? '1 AI claim to check' : `${position} of ${total} AI claims to check`
}

function placeLabel(review: ClaimReview): string {
  if (review.targets.length === 0) return 'not found in your summary or work bullets'
  const more = review.targets.length - 1
  const place = `in ${review.targets[0].place}`
  return more === 0 ? place : `${place} and ${more} more ${more === 1 ? 'place' : 'places'}`
}

/**
 * One line above the preview that walks through the phrases AI added to this
 * CV. It sits with the preview because that is where the phrases are
 * highlighted, and it disappears once nothing is left to check.
 */
export function ClaimReviewBar({ review, onEdit }: { review: ClaimReview; onEdit: () => void }) {
  if (review.active === null) return null
  const found = review.targets.length > 0
  const several = review.open.length > 1

  return (
    <section
      aria-label="AI claims to check"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-surface px-3 py-2"
    >
      <Badge tone="attention" title={EXPLANATION}>
        {countLabel(review.open.indexOf(review.active) + 1, review.open.length)}
      </Badge>
      <p className="min-w-0 flex-1 basis-40 truncate text-sm text-fg-muted" aria-live="polite">
        {found ? (
          <button
            type="button"
            onClick={review.reveal}
            title="Show in the preview"
            className="rounded-chip font-medium text-fg-heading underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {review.wording}
          </button>
        ) : (
          <span className="font-medium text-fg-heading">{review.wording}</span>
        )}{' '}
        {placeLabel(review)}
        <span className="sr-only">. {EXPLANATION}</span>
      </p>
      <div className="flex items-center gap-1.5">
        {several && (
          <>
            <Button variant="ghost" size="icon" aria-label="Previous claim" onClick={() => review.step(-1)}>
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Next claim" onClick={() => review.step(1)}>
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </Button>
          </>
        )}
        {found && (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Edit text
          </Button>
        )}
        {/* aria-disabled, not disabled: a disabled button drops keyboard focus,
            and the next claim's button is this same one. */}
        <Button
          variant="secondary"
          size="sm"
          aria-disabled={review.saving}
          aria-label={found ? `It's true: ${review.wording}` : `Clear ${review.wording}`}
          onClick={() => void review.confirm()}
        >
          <Check aria-hidden="true" className="h-3.5 w-3.5" />
          {found ? "It's true" : 'Clear'}
        </Button>
      </div>
      {review.failed && (
        <p role="alert" className="basis-full text-sm text-fg-danger">
          Could not save that. Try again.
        </p>
      )}
    </section>
  )
}
