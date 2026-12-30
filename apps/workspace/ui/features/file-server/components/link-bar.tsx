'use client'

import { useEffect, useRef, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, Check } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderLink } from '@/lib/file-server/folder-links'
import { askHref } from '@/shared/navigation/ask-href'
import type { Linking } from '../hooks/use-linking'
import { lastStep } from '../lib/address'
import { isExisting, projectsToMake, type ExistingProject, type LinkToMake } from '../lib/matching'

const Bar = ({ children, ...props }: { children: ReactNode; 'data-testid': string }): JSX.Element => (
  <div
    className="bg-card scroll-edge-bottom sticky bottom-0 z-20 -mx-6 -mb-5 flex flex-col gap-x-4 gap-y-3 rounded-b-surface px-6 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end"
    {...props}
  >
    {children}
  </div>
)

const NAMED_UNSEEN = 3

/** Says exactly what the press does: how many projects are made, and how many folders go to one that is there. */
interface LinkBarProps {
  links: readonly LinkToMake[]
  /** Of these, the folders no row on the screen shows. */
  unseen: readonly string[]
  /** Null where no search hides them. */
  onShowAll: (() => void) | null
  linking: Linking
  onLink: () => void
}

export function LinkBar({ links, unseen, onShowAll, linking, onLink }: LinkBarProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const fresh = projectsToMake(links).length
  const known = links.filter(({ project }) => isExisting(project)).length
  const label = [...(fresh > 0 ? [t('matching.make', { count: fresh, formatted: count(fresh) })] : []), ...(known > 0 ? [t('matching.link', { count: known, formatted: count(known) })] : [])].join(', ')
  const left = unseen.length - NAMED_UNSEEN
  return (
    <Bar data-testid="file-server-link-bar">
      {unseen.length > 0 && (
        <p className="min-w-0 text-sm text-pretty sm:basis-full" data-testid="file-server-link-unseen">
          {t('matching.unseen', { count: unseen.length, formatted: count(unseen.length) })}{' '}
          <span className="font-medium [overflow-wrap:anywhere]">{unseen.slice(0, NAMED_UNSEEN).map(lastStep).join(', ')}</span>
          {left > 0 && ` ${t('matching.unseenMore', { count: left, formatted: count(left) })}`}
          {onShowAll && (
            <Button type="button" variant="inline" className="touch-target ml-2" onClick={onShowAll} data-attr="file-server-link-show-all" data-testid="file-server-link-show-all">
              {t('matching.showAll')}
            </Button>
          )}
        </p>
      )}
      {fresh > 0 && <p className="text-muted-foreground min-w-0 flex-1 text-sm text-pretty">{t('matching.whoSees', { count: fresh })}</p>}
      <BusyButton
        type="button"
        className="shrink-0"
        busy={linking.running}
        busyLabel={linking.making ? t('matching.making', { made: count(linking.making.made), of: count(linking.making.of) }) : t('matching.linking')}
        onClick={onLink}
        data-attr="file-server-link-all"
        data-testid="file-server-link-all"
      >
        {label.charAt(0).toUpperCase() + label.slice(1)}
      </BusyButton>
    </Bar>
  )
}

export interface Ready {
  /** Of what was linked, the project whose folder was worked on last. */
  project: ExistingProject
  others: number
  links: readonly FolderLink[]
  /** The projects that this press made, and that undoing it takes away. */
  created: readonly ExistingProject[]
}

export function ReadyBar({ ready: { project, others }, undoing, onUndo }: { ready: Ready; undoing: boolean; onUndo: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const next = useRef<HTMLAnchorElement>(null)
  useEffect(() => next.current?.focus({ preventScroll: true }), [])
  return (
    <Bar data-testid="file-server-ready">
      <p className="arrives flex min-w-0 items-start sm:basis-full gap-2 text-sm text-pretty" role="status">
        <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="font-medium [overflow-wrap:anywhere]">{t('matching.ready', { project: project.name })}</span>
          {others > 0 && <span className="text-muted-foreground"> {t('matching.readyToo', { count: others, formatted: count(others) })}</span>}
        </span>
      </p>
      <BusyButton type="button" variant="ghost" className="shrink-0" busy={undoing} busyLabel={t('matching.undoing')} onClick={onUndo} data-attr="file-server-link-undo" data-testid="file-server-link-undo">
        {t('matching.undo')}
      </BusyButton>
      <Button asChild className="shrink-0" data-attr="file-server-first-question" data-testid="file-server-first-question">
        <Link ref={next} href={askHref(project.id, t('matching.firstQuestion'))}>
          {t('matching.askFirst')}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </Bar>
  )
}
