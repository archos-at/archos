'use client'

import type { FormEvent, JSX, ReactNode } from 'react'
import { X } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { cn } from '@/lib/utils'

/** Appears where it stands, on a phone too: nothing in the log comes in from an edge. */
export const STANDS_STILL =
  'phone:data-[state=open]:slide-in-from-bottom-0 phone:data-[state=closed]:slide-out-to-bottom-0 phone:data-[state=open]:fade-in-0 phone:data-[state=closed]:fade-out-0'

const writeOn = (event: Event): void => {
  const field = event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector('textarea') : null
  if (!field) return
  event.preventDefault()
  field.focus()
  field.setSelectionRange(field.value.length, field.value.length)
}

/** One sentence to write, one press to keep it. */
export function DecisionWindow({
  open,
  title,
  about,
  save,
  busy,
  refused,
  dirty,
  ready,
  onSave,
  onClose,
  questionFirst = null,
  children,
  testId,
}: {
  open: boolean
  title: string
  /** What the new sentence answers or replaces. */
  about?: string | null
  save: string
  busy: boolean
  refused: string | null
  dirty: boolean
  ready: boolean
  onSave: () => void
  onClose: () => void
  questionFirst?: ReactNode
  children: ReactNode
  testId: string
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const guard = useUnsavedEditGuard({ dirty: dirty && !busy, onOpenChange: (next) => !next && onClose() })
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    if (ready && !busy) onSave()
  }
  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent fullScreenOnMobile showCloseButton={false} touchFocus="field" onOpenAutoFocus={writeOn} className={cn('sm:max-w-xl', STANDS_STILL)} {...(!about && { 'aria-describedby': undefined })} data-testid={testId}>
          {questionFirst}
          <form onSubmit={submit} hidden={questionFirst !== null} className={cn('flex min-w-0 flex-col', questionFirst !== null && 'hidden')}>
            <DialogTitle className="sr-only">{title}</DialogTitle>
            <div className="mb-6 flex items-center justify-between">
              <Button type="button" variant="ghost" size="icon" className="-ml-2.5" aria-label={t('cancel')} onClick={() => guard.onOpenChange(false)} disabled={busy} data-attr={`${testId}-close`}>
                <X aria-hidden />
              </Button>
              <BusyButton type="submit" size="sm" busy={busy} busyLabel={t('saving')} disabled={!ready} data-testid={`${testId}-save`} data-attr={`${testId}-save`}>
                {save}
              </BusyButton>
            </div>
            {about && <DialogDescription className="mb-2">{about}</DialogDescription>}
            {children}
            <Arrival>{refused && <FieldError className="pt-3">{t(`refused.${refused}`)}</FieldError>}</Arrival>
          </form>
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
