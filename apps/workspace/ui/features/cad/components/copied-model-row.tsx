'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { OfficeModelView } from '@/lib/cad/office-wire'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { formatCalendarDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useCopyStand } from '../hooks/use-copy-stand'
import { problemOf } from '../lib/client'
import { CopySwitch } from './copy-switch'

const isHeld = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'reason' in error && error.reason === LEGAL_HOLD_REASON

/** One model of the office: when its first copy came, where the copies lie, and how they go. */
export function CopiedModelRow({
  model,
  client,
  onChanged,
}: {
  model: OfficeModelView
  client: OfficeCadClient
  onChanged: () => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const standOf = useCopyStand()
  const [deleting, setDeleting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { document, project } = model

  const attempt = async (act: () => Promise<void>): Promise<boolean> => {
    setRefusal(null)
    try {
      await act()
      await onChanged()
      return true
    } catch (error) {
      setRefusal(isHeld(error) ? t('office.copies.held') : t(`problems.${problemOf(error)}`))
      return false
    }
  }

  const deleteCopies = async (): Promise<void> => {
    if (!(await attempt(() => client.deleteCopies(project.id, model.id)))) throw new Error('refused')
  }

  return (
    <li className={cn(ROW_HAIRLINE, 'flex flex-wrap items-center gap-x-4 gap-y-3 py-3')} data-testid="office-copied-model">
      <div className="min-w-56 flex-1">
        <p className="text-name [overflow-wrap:anywhere]">{model.name}</p>
        <p className="text-sm [overflow-wrap:anywhere]">{t('office.copies.inProject', { project: project.name })}</p>
        {model.sharing !== 'on' && (
          <p className="text-meta text-muted-foreground">{t(model.sharing === 'paused' ? 'sharing.paused' : 'sharing.off')}</p>
        )}
        {model.firstCopyAt && (
          <p className="text-meta text-muted-foreground">{t('office.copies.since', { date: formatCalendarDate(model.firstCopyAt, locale) })}</p>
        )}
        <p className="text-meta text-muted-foreground">
          {model.newest && document ? (
            <>
              {standOf({ ...model.newest, sharing: model.sharing, switchedOff: null }).version} ·{' '}
              <Link
                href={`/app/projects/${encodeURIComponent(project.id)}/files?doc=${encodeURIComponent(document.id)}`}
                className="underline underline-offset-4"
              >
                {t('office.copies.count', { count: model.copies })}
              </Link>
            </>
          ) : (
            t('sharing.none')
          )}
        </p>
        {refusal && !deleting && (
          <p role="alert" className="text-destructive text-sm">
            {refusal}
          </p>
        )}
      </div>
      {model.mayDelete && (
        <div className="flex flex-wrap items-center gap-3">
          {model.sharing !== 'off' && (
            <CopySwitch
              model={model.name}
              on={model.sharing === 'on'}
              onChange={async (on) => void (await attempt(() => client.pause(project.id, model.id, !on)))}
            />
          )}
          {document && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setDeleting(true)} data-attr="office-copies-delete">
              {t('office.copies.delete')}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(open) => {
          setDeleting(open)
          if (!open) setRefusal(null)
        }}
        title={t('office.copies.deleteTitle', { model: model.name })}
        description={t('office.copies.deleteBody', { file: document?.name ?? model.name, project: project.name })}
        confirmLabel={t('office.copies.deleteAction')}
        cancelLabel={t('connect.cancel')}
        onConfirm={deleteCopies}
        confirmTestId="office-copies-delete-confirm"
      >
        <div className="flex flex-col gap-2 pt-1">
          <p>{t('office.copies.deleteAfter')}</p>
          {refusal && (
            <p role="alert" className="text-destructive">
              {refusal}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </li>
  )
}
