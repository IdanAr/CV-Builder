'use client'

import { useCallback, useRef, useState } from 'react'
import { toast } from '@/lib/stores/toast.store'

/**
 * Favorites for the CV library and the editor's top bar. The star flips at
 * once; the save follows. In the library it lives in CvLibrary, like
 * useCvDeletion, so a choice survives switching between table and cards.
 *
 * `overrides` holds this visit's choices on top of what the server rendered.
 * Saves for one CV are queued: two quick presses sent in parallel could land
 * out of order and store the wrong one.
 */
export function useCvFavorites() {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const queues = useRef(new Map<string, Promise<void>>())
  const latest = useRef(new Map<string, boolean>())

  const apply = useCallback((id: string, value: boolean) => {
    latest.current.set(id, value)
    setOverrides((prev) => new Map(prev).set(id, value))
  }, [])

  const setFavorite = useCallback(
    (id: string, title: string, value: boolean) => {
      apply(id, value)
      const send = async () => {
        try {
          const res = await fetch(`/api/resumes/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isFavorite: value }),
          })
          if (!res.ok) throw new Error('Favorite failed')
        } catch (err) {
          console.error(err)
          // A newer press is already queued and will settle the final state.
          if (latest.current.get(id) === value) apply(id, !value)
          toast.error(`Could not update "${title}". Please try again.`)
        }
      }
      const previous = queues.current.get(id)
      const run = previous ? previous.then(send) : send()
      queues.current.set(id, run)
      void run.then(() => {
        if (queues.current.get(id) === run) queues.current.delete(id)
      })
    },
    [apply]
  )

  /** Resolves once every save has finished, or null when none is running. Never rejects: a failure has already been reported. */
  const pendingSaves = useCallback(
    () => (queues.current.size === 0 ? null : Promise.all(queues.current.values())),
    []
  )

  return { overrides, setFavorite, pendingSaves }
}
