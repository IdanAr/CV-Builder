import { findPhrase } from './locate'

const MAX_FRAMES = 60

/**
 * How tall the field's text is up to `end`. Browsers do not scroll a textarea
 * to a selection set from code, and cannot say where it is, so this lays the
 * same text out in a throwaway copy. Without it the selected words can be out
 * of sight in a three-line bullet field.
 */
function textHeight(field: HTMLTextAreaElement, end: number): number {
  const copy = field.cloneNode() as HTMLTextAreaElement
  copy.value = field.value.slice(0, end)
  copy.style.cssText = `position:absolute;visibility:hidden;height:0;min-height:0;width:${field.offsetWidth}px`
  field.after(copy)
  const height = copy.scrollHeight
  copy.remove()
  return height
}

/**
 * Focuses the form field holding `raw` and selects `phrase` in it.
 *
 * The field usually does not exist yet when this is called: its accordion has
 * to open first. So it looks again each frame, for about a second. Fields are
 * matched by content because bullets carry no stable id.
 */
export function focusClaimField(raw: string, phrase: string): void {
  const value = raw.replace(/\r\n?/g, '\n') // as a textarea reports it
  let frames = 0

  function attempt() {
    const field = Array.from(
      document.querySelectorAll<HTMLTextAreaElement>('#editor-panel-edit textarea')
    ).find((el) => el.value === value)
    if (!field) {
      if (++frames < MAX_FRAMES) requestAnimationFrame(attempt)
      return
    }
    const [range] = findPhrase(value, phrase)
    if (range) field.setSelectionRange(...range)
    field.focus({ preventScroll: true })
    if (range) field.scrollTop = textHeight(field, range[1]) - field.clientHeight / 2
    // EditTab starts a smooth scroll to the section's header in the frame after
    // it opens. Scrolling after that cancels it, so the field wins.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => field.scrollIntoView({ behavior: 'auto', block: 'center' }))
    )
  }

  requestAnimationFrame(attempt)
}
