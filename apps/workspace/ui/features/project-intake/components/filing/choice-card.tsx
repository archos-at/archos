'use client'

import type { JSX } from 'react'
import { Folder, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { formatBytes } from '@/lib/format'
import type { ChoiceOutcome } from './choice-outcome'
import { FilingCard } from './filing-atoms'
import type { FilingChoice } from './use-filing-setup'

function stays(choice: FilingChoice, outcome: ChoiceOutcome, t: Translator, locale: string): string {
  if (outcome.staying === 0) return t('choice.nothingStays')
  const reasons = [...choice.excluded].map((path) => choice.proposed.get(path))
  const kinds = new Set(reasons.map((reason) => (reason ? t(`summary.reasons.${reason}`) : t('choice.offFolders'))))
  const what = [
    ...kinds,
    ...(outcome.held > 0 ? [t('choice.sensitive', { count: outcome.held })] : []),
    ...(outcome.refused > 0 ? [t('choice.refused', { count: outcome.refused })] : []),
  ]
  return t('choice.stays', {
    count: outcome.staying,
    what: new Intl.ListFormat(locale, { type: 'conjunction' }).format(what),
  })
}

export function chosenName(choice: FilingChoice, t: Translator): string {
  const { children } = choice.tree.root
  return children.length === 1 ? (children[0]?.name ?? '') : t('tree.allChosen')
}

/** What goes up and what stays, in one look; the folders themselves only open on demand. */
export function ChoiceCard({
  choice,
  outcome,
  onAdjust,
  onOther,
}: {
  choice: FilingChoice
  outcome: ChoiceOutcome
  onAdjust: () => void
  onOther: () => void
}): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const { locale } = useLocale()
  const folders = choice.tree.byPath.size - 1
  return (
    <FilingCard data-testid="filing-choice-card" aria-label={t('summary.label')}>
      <div className="border-border/60 flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-5 py-4 md:px-6">
        <Folder className="text-muted-foreground size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{chosenName(choice, t)}</p>
          <p className="text-muted-foreground text-[13px] tabular-nums">
            {t('choice.folders', { count: folders, size: formatBytes(choice.summary.totalSize, locale) })}
          </p>
        </div>
        <Button type="button" variant="inline" className="text-muted-foreground touch-target text-[13px]" onClick={onOther} data-attr="intake-other-folder">
          {t('head.other')}
        </Button>
      </div>
      <div className="flex flex-col gap-4 px-5 py-6 md:flex-row md:items-center md:justify-between md:px-6">
        <div className="min-w-0">
          <p className="text-[26px] font-medium leading-tight tabular-nums" data-testid="filing-uploading-count">
            {t('choice.uploading', { count: outcome.uploading })}
          </p>
          <p className="text-muted-foreground mt-1.5 text-pretty text-sm" data-testid="filing-summary">
            {stays(choice, outcome, t, locale)}
          </p>
        </div>
        <Button type="button" variant="secondary" className="h-10 shrink-0 self-start md:self-auto" onClick={onAdjust} data-attr="intake-adjust-folders">
          {t('choice.adjust')}
        </Button>
      </div>
    </FilingCard>
  )
}

export function UnreadNote({ outcome }: { outcome: ChoiceOutcome }): JSX.Element | null {
  const t = useTranslations(intakeFilingStepCopy)
  const { locale } = useLocale()
  const { mails, drawings, others } = outcome.unread
  if (mails + drawings + others === 0) return null
  const what = new Intl.ListFormat(locale, { type: 'conjunction' }).format([
    ...(drawings > 0 ? [t('unread.drawings', { count: drawings })] : []),
    ...(mails > 0 ? [t('unread.mails', { count: mails })] : []),
    ...(others > 0 ? [t('unread.others', { count: others })] : []),
  ])
  return (
    <p className="text-muted-foreground flex gap-2.5 text-[13px] leading-snug" role="status" data-testid="filing-unread-note">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="text-pretty">
        {t('unread.note', { what })}
        {drawings > 0 && ` ${t('unread.drawingTip')}`}
      </span>
    </p>
  )
}
