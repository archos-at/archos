'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useOpenModel, type OpenModel } from '../hooks/open-model'
import { useModelLink } from '../hooks/use-model-link'
import { DOORWAY_PATH } from '../lib/office'
import type { Notice } from '../lib/station'
import { HighlightInProgram } from './highlight-in-program'
import { SameModelChoice, ShareOpenModel, SharingChoice, useSharingChoice } from './model-sharing'
import { StationAction } from './station-action'
import { ICON_OF } from './station-picture'
import { useStationSentence } from './station-states'

/** Above the message field: what keeps the open model and this chat apart, the press that brings them together, and the end of any highlight. */
export function OpenModelNotice(): JSX.Element {
  const open = useOpenModel()
  const notice = open?.notice ?? null
  const painted = open?.highlighted ?? null
  return (
    <div
      role="status"
      className="before:bg-background relative before:pointer-events-none before:absolute before:inset-x-0 before:top-4 before:-bottom-8 before:-z-10 empty:hidden"
    >
      <AnimatePresence initial={false}>
        {painted?.linkedProjectId && (
          <HeightArrival key="highlighted" className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pb-2')}>
            <HighlightInProgram projectId={painted.linkedProjectId} projectKey={painted.projectKey} />
          </HeightArrival>
        )}
        {open && notice && (
          <HeightArrival key={notice.kind} className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pb-2')}>
            <Line open={open} notice={notice} />
          </HeightArrival>
        )}
      </AnimatePresence>
    </div>
  )
}

function Line({ open, notice }: { open: OpenModel; notice: Notice }): JSX.Element {
  const t = useTranslations(cadCopy)
  const say = useStationSentence()
  const Icon = ICON_OF[notice.kind]
  const nameOf = (model: CadModelView): string => model.projectName || t('connect.untitled')

  const [sentence, action] = ((): [string, JSX.Element | null] => {
    switch (notice.kind) {
      case 'closed':
        return [t('notice.closed'), null]
      case 'several':
        return [t('several.notice'), <ToDoorway key="go" label={t('several.choose')} />]
      case 'not-connected':
        return [t('notice.notConnected'), <ToDoorway key="go" label={t('notice.connect')} />]
      case 'elsewhere':
        return [
          t('notice.elsewhere', {
            model: nameOf(notice.model),
            project: notice.model.linkedProjectName ?? '',
          }),
          <Go
            key="go"
            href={`/app/projects/${encodeURIComponent(notice.projectId)}/chat?new=1`}
            label={t('notice.goThere')}
          />,
        ]
      case 'unlinked':
        return [
          t('notice.unlinked', { model: nameOf(notice.model) }),
          open.projectId ? (
            <LinkHere key="go" projectId={open.projectId} model={notice.model} onLinked={open.reload} />
          ) : (
            <ToDoorway key="go" label={t('notice.chooseProject')} />
          ),
        ]
      case 'unshared':
        return [
          t('sharing.asks', { model: nameOf(notice.model) }),
          <ShareOpenModel key="go" model={notice.model} onAnswered={open.reload} />,
        ]
      default:
        return [
          say(notice),
          <StationAction key="go" station={notice} office={open.office} leave={false} size="sm" />,
        ]
    }
  })()

  return (
    <div
      className="bg-popover text-popover-foreground rounded-surface flex items-center gap-3 px-3.5 py-2.5 text-sm shadow-sm"
      data-testid="open-model-notice"
      data-state={notice.kind}
    >
      {Icon === 'busy' ? (
        <Spinner size="sm" aria-hidden />
      ) : (
        <Icon className="text-warning size-5 shrink-0" aria-hidden />
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]">{sentence}</p>
        {action}
      </div>
    </div>
  )
}

const Go = ({ href, label }: { href: string; label: string }): JSX.Element => (
  <Button asChild size="sm" data-attr="cad-notice-go">
    <Link href={href}>{label}</Link>
  </Button>
)

const ToDoorway = ({ label }: { label: string }): JSX.Element => <Go href={DOORWAY_PATH} label={label} />

function LinkHere({
  projectId,
  model,
  onLinked,
}: {
  projectId: string
  model: CadModelView
  onLinked: () => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const sharing = useSharingChoice()
  const link = useModelLink(model, onLinked, sharing.shares)
  return (
    <>
      {link.question ? (
        <SameModelChoice link={link} />
      ) : (
        <BusyButton
          type="button"
          size="sm"
          busy={link.busy !== null}
          busyLabel={t('link.linking')}
          onClick={() => void link.linkTo(projectId, () => Promise.resolve(projectId))}
          data-attr="cad-notice-link"
        >
          {t('notice.linkHere')}
        </BusyButton>
      )}
      {!link.question && <SharingChoice choice={sharing} model={model.projectName || t('connect.untitled')} className="w-full" />}
      {link.problem && <p className="text-destructive w-full text-sm">{t(`problems.${link.problem}`)}</p>}
    </>
  )
}
