'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { Box, FolderOpen } from 'lucide-react'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { OfficeModelView } from '@/lib/cad/office-wire'
import { isSentHere, type ModelCopying } from '@/lib/cad/states/state-wire'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { formatCalendarDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { problemOf } from '../lib/client'
import { modelFileHref } from '../lib/office'
import { CopySwitch } from './copy-switch'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'
import { Arrival } from '@/components/motion/height-arrival'

const isHeld = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'reason' in error && error.reason === LEGAL_HOLD_REASON

export interface CopiedModel {
  name: string
  places: OfficeModelView[]
}

/** One model of the office once, with every project its copies lie in beneath it. */
export function modelsByName(models: readonly OfficeModelView[]): CopiedModel[] {
  const byName = new Map<string, OfficeModelView[]>()
  for (const model of models) byName.set(model.name, [...(byName.get(model.name) ?? []), model])
  return [...byName].map(([name, places]) => ({ name, places }))
}

interface Changing {
  client: OfficeCadClient
  onChanged: () => Promise<void>
}

/** A model: its name with the cube it is, then each project it lies in, and where new versions go when there are several. */
export function CopiedModelRow({ model: { name, places }, client, onChanged }: Changing & { model: CopiedModel }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <li className={cn(ROW_HAIRLINE, 'flex flex-col gap-1 py-3')} data-testid="office-copied-group" {...MODEL_CONTENT}>
      <p className="text-name flex flex-wrap items-center gap-x-2">
        <Box className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="[overflow-wrap:anywhere]">{name}</span>
        {places.length > 1 && <span className="text-meta text-muted-foreground font-normal">{t('office.copies.inProjects', { count: places.length })}</span>}
      </p>
      {places.length > 1 && <WhereNewVersionsGo places={places} />}
      <ul className="flex flex-col gap-3 pl-6">
        {places.map((place) => (
          <CopiedModelPlace key={place.id} model={place} client={client} onChanged={onChanged} />
        ))}
      </ul>
    </li>
  )
}

function WhereNewVersionsGo({ places }: { places: readonly OfficeModelView[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  if (places.some(({ standing }) => standing.copying.kind === 'office-off')) return null
  const named = (kind: ModelCopying['kind']): string[] =>
    places.filter(({ standing }) => standing.copying.kind === kind).map(({ project }) => t('office.copies.projectNamed', { project: project.name }))
  const list = (names: string[]): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
  const [receiving, paused] = [named('on'), named('paused')]
  const words =
    receiving.length > 0
      ? [
          t(receiving.length === 1 ? 'office.copies.whereNew.one' : 'office.copies.whereNew.several', { projects: list(receiving) }),
          ...(places.length > receiving.length ? [t('office.copies.whereNew.kept', { count: places.length - receiving.length })] : []),
        ]
      : [paused.length > 0 ? t('office.copies.whereNew.paused', { count: paused.length, projects: list(paused) }) : t('office.copies.whereNew.none'), t('office.copies.whereNew.keptAll')]
  return (
    <p className="text-meta text-muted-foreground pl-6 text-pretty" data-testid="office-copied-where-new">
      {words.join(' ')}
    </p>
  )
}

/** Where one model's copies lie: the project, when its first copy came, and how they go. */
function CopiedModelPlace({ model, client, onChanged }: Changing & { model: OfficeModelView }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useCopyStanding()(model.standing)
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
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3" data-testid="office-copied-model">
      <div className="min-w-56 flex-1">
        <p className="flex items-center gap-2 text-sm">
          <FolderOpen className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="[overflow-wrap:anywhere]">{t('office.copies.inProject', { project: project.name })}</span>
        </p>
        {words.stopped && <p className="text-meta text-muted-foreground">{words.stopped}</p>}
        {model.firstCopyAt && (
          <p className="text-meta text-muted-foreground">{t('office.copies.since', { date: formatCalendarDate(model.firstCopyAt, locale) })}</p>
        )}
        <p className="text-meta text-muted-foreground">
          {model.standing.newest && document ? (
            <>
              {words.version} ·{' '}
              <Link href={modelFileHref(project.id, document.id)} className="underline underline-offset-4">
                {t('office.copies.count', { count: model.copies })}
              </Link>
            </>
          ) : (
            t('sharing.none')
          )}
        </p>
        <Arrival>
          {refusal && !deleting && (
            <p role="alert" className="text-destructive text-sm">
              {refusal}
            </p>
          )}
        </Arrival>
      </div>
      {model.mayDelete && (
        <div className="flex flex-wrap items-center gap-3">
          {isSentHere(model.standing.copying) && (
            <CopySwitch
              model={model.name}
              project={project.name}
              on={model.standing.copying.kind === 'on'}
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
          <Arrival>
            {refusal && (
              <p role="alert" className="text-destructive">
                {refusal}
              </p>
            )}
          </Arrival>
        </div>
      </ConfirmDialog>
    </li>
  )
}
