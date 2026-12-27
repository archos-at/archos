'use client'

import type { JSX, ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { namedRefusal } from '../lib/refusal-sentence'

interface LookSaveBarProps {
  overtaken: boolean
  marked: number
  /** Without a place on the page, so said here. */
  unplaced: readonly string[]
  /** Values that cannot be saved as they are; a refusal is asked again. */
  blocked: boolean
  refused: boolean
  saving: boolean
  onShow: () => void
  onDiscard: () => void
  onSave: () => void
  onTakeTheirs: () => void
  onSaveOver: () => void
}

/** What is not saved yet, and in the same place why it cannot be. */
export function LookSaveBar(props: LookSaveBarProps): JSX.Element {
  const { overtaken, marked, unplaced, blocked, refused, saving, onShow, onDiscard, onSave, onTakeTheirs, onSaveOver } = props
  const t = useTranslations(designSystemsCopy)
  if (overtaken)
    return (
      <Bar
        said={
          <Said testId="design-system-overtaken">
            <p className="font-medium">{t('overtaken.title')}</p>
            <p className="text-muted-foreground">{t('overtaken.body')}</p>
          </Said>
        }
      >
        <Button data-attr="appearance-draft-discard" variant="ghost" disabled={saving} onClick={onTakeTheirs}>
          {t('overtaken.theirs')}
        </Button>
        <BusyButton data-attr="appearance-draft-save" className="max-sm:flex-1" busy={saving} busyLabel={t('saving')} onClick={onSaveOver}>
          {t('overtaken.mine')}
        </BusyButton>
      </Bar>
    )
  const stuck = marked + unplaced.length > 0
  return (
    <Bar
      said={
        stuck ? (
          <Said testId="design-system-refused">
            {refused ? <p className="font-medium">{t('refused.title')}</p> : null}
            {marked > 0 ? (
              <p>
                {t('refused.marked', { count: marked })}{' '}
                <Button data-attr="appearance-refusal-show" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onShow}>
                  {t('refused.show')}
                </Button>
              </p>
            ) : null}
            {unplaced.map((problem) => (
              <p key={problem}>{namedRefusal(t, problem)}</p>
            ))}
          </Said>
        ) : (
          <p className="mr-auto min-w-0 truncate pl-1 text-sm font-medium max-sm:sr-only">{t('unsaved')}</p>
        )
      }
      stacked={stuck}
    >
      <Button data-attr="appearance-draft-discard" variant="ghost" disabled={saving} onClick={onDiscard}>
        {t('discard')}
      </Button>
      <BusyButton data-attr="appearance-draft-save" className="max-sm:flex-1" busy={saving} busyLabel={t('saving')} disabled={blocked} onClick={onSave}>
        {t('save')}
      </BusyButton>
    </Bar>
  )
}

function Bar({ said, stacked = true, children }: { said: ReactNode; stacked?: boolean; children: ReactNode }): JSX.Element {
  return (
    <div
      className="arrives bg-sheet sticky bottom-2 z-20 flex flex-wrap items-center justify-end gap-2 rounded-lg p-2 shadow-md sm:bottom-4 sm:gap-3 sm:p-3"
      data-testid="design-system-save-bar"
    >
      {said}
      <div className={stacked ? 'flex items-center justify-end gap-2 max-sm:w-full sm:gap-3' : 'contents'}>{children}</div>
    </div>
  )
}

function Said({ testId, children }: { testId: string; children: ReactNode }): JSX.Element {
  return (
    <div role="alert" data-testid={testId} className="mr-auto flex min-w-0 items-start gap-2 pl-1 text-sm max-sm:w-full sm:flex-1">
      <CircleAlert className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-0.5">{children}</div>
    </div>
  )
}
