'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useResumeEditorStore } from '@/lib/stores/resume-editor.store'
import { toast } from '@/lib/stores/toast.store'
import { locateClaim, openClaims, resolveActive, type ClaimTarget } from '@/lib/claims/locate'
import type { ResumeData } from '@/lib/schemas/resume.zod'

/** How long the text must hold still before an edited-out claim is saved as gone. */
const SAVE_DELAY_MS = 1000

export interface ClaimReview {
  /** Claims still waiting, in stored order. */
  open: string[]
  active: string | null
  /** How the CV writes the active claim, or the stored phrase when it is not in the text. */
  wording: string
  /** Where the active claim sits. Empty when it is not in the summary or a work bullet. */
  targets: ClaimTarget[]
  saving: boolean
  failed: boolean
  /** Changes each time the preview should scroll to the active claim. */
  scrollKey: number
  /** Selects a claim; `targetKey` says which of its occurrences was clicked. */
  select: (claim: string, targetKey?: string) => void
  /** Moves to the next or previous open claim and scrolls to it. */
  step: (delta: 1 | -1) => void
  /** Scrolls the preview to the active claim. */
  reveal: () => void
  /** The user vouches for the active claim. */
  confirm: () => Promise<void>
}

/**
 * Review state for the AI claims on one CV.
 *
 * The job-search pipeline writes tailored text straight into a document, so
 * these phrases reach the CV without the approval every interactive AI feature
 * asks for. Each one leaves the list in one of two ways: the user confirms it,
 * or edits it out of the text. Undoing that edit brings it back, which is why
 * the list is derived from the live text rather than shrunk in place.
 */
export function useClaimReview(resumeId: string, claims: string[], initialData: ResumeData): ClaimReview {
  // Fixed for the life of the editor: the server's list when the CV opened.
  const [all] = useState(claims)
  const [presentAtOpen] = useState(() => new Set(claims.filter((c) => locateClaim(initialData, c) !== null)))
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(() => new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const [targetKey, setTargetKey] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [scrollKey, setScrollKey] = useState(0)

  // Until the shell hydrates the store it holds an empty CV, or the previous
  // one, and every claim would look edited out.
  const liveData = useCallback(
    (s: { resumeId: string; data: ResumeData }) => (s.resumeId === resumeId ? s.data : initialData),
    [resumeId, initialData]
  )
  // Selecting the derived list, not `data`, keeps the editor shell from
  // re-rendering on every keystroke.
  const open = useResumeEditorStore(
    useShallow((s) => (all.length === 0 ? all : openClaims(all, confirmed, presentAtOpen, liveData(s))))
  )
  const active = resolveActive(all, open, selected)
  const activeData = useResumeEditorStore((s) => (active === null ? null : liveData(s)))
  const location = useMemo(
    () => (active === null || activeData === null ? null : locateClaim(activeData, active)),
    [active, activeData]
  )
  const targets = useMemo(() => {
    const found = location?.targets ?? []
    // The occurrence the user clicked goes first: that is the one to edit.
    return [...found].sort((a, b) => Number(b.key === targetKey) - Number(a.key === targetKey))
  }, [location, targetKey])

  // Includes a confirmation that is still being saved, so a save that runs
  // meanwhile cannot put the claim back.
  const confirmedRef = useRef(new Set<string>())
  const savedRef = useRef(JSON.stringify(all))
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())

  // Saves run one at a time, and each works out the list when its turn comes,
  // so the last write always holds the latest state.
  const save = useCallback(() => {
    const run = queueRef.current.then(async () => {
      const list = openClaims(all, confirmedRef.current, presentAtOpen, liveData(useResumeEditorStore.getState()))
      const res = await fetch(`/api/resumes/${resumeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingApprovals: list }),
      })
      if (!res.ok) throw new Error('Could not save the reviewed claims')
      savedRef.current = JSON.stringify(list)
      return list
    })
    queueRef.current = run.catch(() => {})
    return run
  }, [all, presentAtOpen, liveData, resumeId])

  // Claims edited out of the text, or brought back by undo. A failed save here
  // leaves the stored claim flagged, which is the safe way to be wrong.
  const openKey = JSON.stringify(open)
  useEffect(() => {
    if (openKey === savedRef.current) return
    const timer = setTimeout(() => {
      save().catch((err) => console.error(err))
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [openKey, save])

  // Leaving within that delay would otherwise drop the save.
  const latestRef = useRef({ openKey, save })
  useEffect(() => {
    latestRef.current = { openKey, save }
  })
  useEffect(
    () => () => {
      const { openKey: key, save: flush } = latestRef.current
      if (key !== savedRef.current) flush().catch((err) => console.error(err))
    },
    []
  )

  const select = useCallback((claim: string, key?: string) => {
    setSelected(claim)
    setTargetKey(key)
    setFailed(false)
  }, [])

  const reveal = useCallback(() => setScrollKey((k) => k + 1), [])

  function step(delta: 1 | -1) {
    if (active === null) return
    select(open[(open.indexOf(active) + delta + open.length) % open.length])
    reveal()
  }

  async function confirm() {
    if (active === null || saving) return
    const claim = active
    setSaving(true)
    setFailed(false)
    confirmedRef.current.add(claim)
    try {
      const left = await save()
      setConfirmed(new Set(confirmedRef.current))
      // Pins the position, so the list moves on to the claim after this one.
      setSelected(claim)
      setTargetKey(undefined)
      if (left.length === 0) toast.success('All AI claims checked')
      else reveal()
    } catch (err) {
      console.error(err)
      // The claim stays listed: hiding it would pass off unchecked text as checked.
      confirmedRef.current.delete(claim)
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return {
    open,
    active,
    wording: location?.wording ?? active ?? '',
    targets,
    saving,
    failed,
    scrollKey,
    select,
    step,
    reveal,
    confirm,
  }
}
