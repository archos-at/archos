'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'

/** "Note all 4": notes every change the reader has not noted. A change to a level, a dimension or a fire rating is skipped and stays listed apart. */
export function NoteAll({ review, changes }: { review: DocumentReview; changes: readonly AnnotationView[] }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  if (changes.length === 0) return null
  const guarded = changes.filter((change) => change.change?.guard).length
  const notes = changes.length - guarded
  const note = async () => {
    setState('sending')
    try {
      await review.round.note(
        changes.map((change) => change.id),
        true
      )
      setState('idle')
      setOpen(false)
    } catch {
      setState('failed')
    }
  }
  const trigger = (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="h-6 px-2 text-xs"
      disabled={state === 'sending' || notes === 0}
      onClick={guarded === 0 ? note : undefined}
      data-attr="review-note-all"
      data-testid="review-note-all"
    >
      {t('review.balls.noteAll', { count: notes })}
    </Button>
  )
  if (guarded === 0) return trigger
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-68 p-4" data-testid="review-note-all-confirm">
        <p className="text-sm font-medium">{t('review.balls.noteAllAsk', { count: changes.length })}</p>
        <p className="text-muted-foreground mt-1 text-xs">
          {t('review.balls.noteAllBody', { count: notes })} <span className="text-warning font-medium">{t('review.balls.noteAllGuarded', { count: guarded })}</span>
        </p>
        {state === 'failed' && (
          <p role="alert" className="text-destructive mt-2 text-xs">
            {t('review.balls.noteFailed')}
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Button type="button" size="sm" disabled={state === 'sending'} onClick={note} data-attr="review-note-all-confirm">
            {t('review.balls.noteSome', { count: notes })}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)} data-attr="review-note-all-cancel">
            {t('review.balls.cancel')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
