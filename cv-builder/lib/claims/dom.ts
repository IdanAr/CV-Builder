import { findPhrase } from './locate'

export interface ClaimRect {
  top: number
  left: number
  width: number
  height: number
}

/** One highlighted occurrence. A phrase that wraps has one rect per line. */
export interface ClaimMark {
  id: string
  claim: string
  targetKey: string
  rects: ClaimRect[]
  /** True on light text (the sidebar rail), which needs a different highlight to stay readable. */
  onDark: boolean
}

/** A Range over `[start, end)` of an element's text, which may span bold or italic runs. */
function rangeOf(el: Element, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let offset = 0
  let started = false
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    if (!started && start < offset + length) {
      range.setStart(node, start - offset)
      started = true
    }
    if (started && end <= offset + length) {
      range.setEnd(node, end - offset)
      return range
    }
    offset += length
  }
  return null
}

function hasLightText(el: Element): boolean {
  const channels = getComputedStyle(el).color.match(/[\d.]+/g)?.map(Number)
  if (!channels || channels.length < 3) return false
  const [r, g, b] = channels
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140
}

/**
 * Finds the claims in the rendered preview and measures them against `origin`.
 * It only reads: the template's own DOM belongs to React and to the page-break
 * measurements, so the highlights are drawn in a layer above it.
 */
export function measureClaims(root: Element, origin: Element, claims: readonly string[]): ClaimMark[] {
  const base = origin.getBoundingClientRect()
  const marks: ClaimMark[] = []
  let bullet = 0
  root.querySelectorAll<HTMLElement>('[data-pv-claimable]').forEach((el) => {
    // Same numbering as claimTargets: every work bullet counts, matched or not.
    const targetKey = el.dataset.pvClaimable === 'summary' ? 'summary' : `bullet-${bullet++}`
    const text = el.textContent ?? ''
    for (const claim of claims) {
      for (const [start, end] of findPhrase(text, claim)) {
        const range = rangeOf(el, start, end)
        if (!range) continue
        const rects = Array.from(range.getClientRects())
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({ top: r.top - base.top, left: r.left - base.left, width: r.width, height: r.height }))
        if (rects.length === 0) continue
        marks.push({ id: `${targetKey}:${claim}:${start}`, claim, targetKey, rects, onDark: hasLightText(el) })
      }
    }
  })
  return marks
}
