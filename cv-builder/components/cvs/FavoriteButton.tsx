'use client'

import { Star } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { CvRow } from './cv-row'

export type OnFavorite = (row: CvRow, value: boolean) => void

/**
 * Pins a CV to the top of the library. Shown there and in the editor. The name stays the same in both states
 * and `aria-pressed` carries the state, so a screen reader does not hear the
 * button rename itself. `data-favorite-id` lets the library return focus here
 * after the row moves.
 */
export function FavoriteButton({
  row,
  onFavorite,
  className,
}: {
  row: Pick<CvRow, 'id' | 'title' | 'isFavorite'>
  onFavorite: (value: boolean) => void
  className?: string
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Favorite ${row.title}`}
      aria-pressed={row.isFavorite}
      title={row.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
      data-favorite-id={row.id}
      onClick={() => onFavorite(!row.isFavorite)}
      className={className}
    >
      <Star aria-hidden="true" className={cn('h-4 w-4', row.isFavorite && 'fill-current text-primary')} />
    </Button>
  )
}
