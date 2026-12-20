'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { measureClaims, type ClaimMark } from '@/lib/claims/dom'
import { cn } from '@/lib/utils'
import type { ResumeData, ResumeMeta } from '@/lib/schemas/resume.zod'
import type { ClaimReview } from './use-claim-review'

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Highlights the unchecked AI claims on the preview page. Clicking one selects
 * it in the review bar.
 *
 * Drawn as a layer over the page, like PreviewEditOverlay, so nothing here can
 * reach the exported file. `data` and `meta` are the debounced copies the
 * template was rendered from: they only say when to measure again.
 */
export function ClaimHighlights({
  innerRef,
  wrapperRef,
  scale,
  data,
  meta,
  review,
}: {
  innerRef: RefObject<HTMLDivElement | null>
  wrapperRef: RefObject<HTMLDivElement | null>
  scale: number
  data: ResumeData
  meta: ResumeMeta
  review: ClaimReview
}) {
  const [marks, setMarks] = useState<ClaimMark[]>([])
  const layerRef = useRef<HTMLDivElement>(null)
  const { open, active, scrollKey } = review
  const targetKey = review.targets[0]?.key

  const measure = useCallback(() => {
    if (!innerRef.current || !wrapperRef.current) return
    setMarks(measureClaims(innerRef.current, wrapperRef.current, open))
  }, [innerRef, wrapperRef, open])

  useEffect(() => {
    measure()
    const inner = innerRef.current
    if (!inner) return
    const ro = new ResizeObserver(() => measure())
    ro.observe(inner)
    // A web font arriving moves words without always changing the page height,
    // which is all the observer can see.
    const fonts = document.fonts
    fonts?.addEventListener?.('loadingdone', measure)
    return () => {
      ro.disconnect()
      fonts?.removeEventListener?.('loadingdone', measure)
    }
  }, [measure, innerRef, scale, data, meta])

  const lastScrollKey = useRef(scrollKey)
  useEffect(() => {
    if (scrollKey === lastScrollKey.current) return
    lastScrollKey.current = scrollKey
    // The place the bar names, which is not always the first on the page: a
    // two-column template can draw a work bullet before the summary.
    const layer = layerRef.current
    const mark =
      layer?.querySelector(`[data-active="true"][data-target="${targetKey}"]`) ??
      layer?.querySelector('[data-active="true"]')
    mark?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center', inline: 'nearest' })
  }, [scrollKey, targetKey])

  return (
    <div ref={layerRef}>
      {marks
        .filter((mark) => open.includes(mark.claim))
        .flatMap((mark) =>
          mark.rects.map((rect, i) => (
            // Out of the tab order: the review bar reaches every claim by
            // keyboard, and these would add a stop for each wrapped line.
            <button
              key={`${mark.id}:${i}`}
              type="button"
              tabIndex={-1}
              aria-label={`Review AI claim: ${mark.claim}`}
              title="Added by AI. Click to review."
              data-active={mark.claim === active}
              data-target={mark.targetKey}
              onClick={() => review.select(mark.claim, mark.targetKey)}
              className={cn(
                // box-content puts the underline below the words, not over them,
                // which matters on a phone where a line is only a few pixels tall.
                'absolute z-10 box-content cursor-pointer border-b-2 border-fg-warning transition-colors',
                // Multiply tints the paper and leaves dark text dark. On the dark
                // rail it would vanish, so light text gets a thin wash instead.
                mark.onDark
                  ? mark.claim === active ? 'bg-border-attention/40' : 'bg-border-attention/20'
                  : mark.claim === active
                    ? 'bg-border-attention mix-blend-multiply'
                    : 'bg-surface-attention mix-blend-multiply'
              )}
              style={rect}
            />
          ))
        )}
    </div>
  )
}
