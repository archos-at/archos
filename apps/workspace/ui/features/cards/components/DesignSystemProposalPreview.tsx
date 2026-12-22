'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { ArrowRight, MessageSquare } from 'lucide-react'
import {
  getDesignSystem,
  type DesignJson,
  type DesignSystemDetail,
} from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DesignSystemSamplePage,
  DesignSystemSampleSlide,
  changesBetween,
  followedByNewerDraft,
  proposedDesignOf,
  type DesignChange,
} from '@/features/design-systems'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { followAccent } from '@/shared/document-design/compiler/accent-ground.mjs'
import { useServerProposal } from '../hooks/use-server-proposal'
import { ProposalReceipt } from './ProposalReceipt'
import { FailureReasons } from './ProposalReceipts'

type Before =
  { status: 'reading' } | { status: 'read'; system: DesignSystemDetail } | { status: 'unreadable' }

function Swatch({ color }: { color: string }): JSX.Element {
  return (
    <span
      className="shadow-press inline-block size-4 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
      aria-hidden
    />
  )
}

function ChangeRow({ change }: { change: DesignChange }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  if (change.kind === 'color') {
    return (
      <li className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1">{t(`colors.slots.${change.slot}`)}</span>
        <Swatch color={change.before} />
        <ArrowRight className="text-muted-foreground size-3.5" aria-hidden />
        <Swatch color={change.after} />
        <span className="sr-only">
          {t('proposal.colorChange', { before: change.before, after: change.after })}
        </span>
      </li>
    )
  }
  if (change.kind === 'series') {
    return (
      <li className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1">{t('colors.slots.series')}</span>
        <span className="flex gap-0.5">
          {change.before.map((color, index) => (
            <Swatch key={index} color={color} />
          ))}
        </span>
        <ArrowRight className="text-muted-foreground size-3.5" aria-hidden />
        <span className="flex gap-0.5">
          {change.after.map((color, index) => (
            <Swatch key={index} color={color} />
          ))}
        </span>
        <span className="sr-only">
          {t('proposal.colorChange', {
            before: change.before.join(', '),
            after: change.after.join(', '),
          })}
        </span>
      </li>
    )
  }
  if (change.kind === 'face') {
    return (
      <li className="text-sm">
        {t('proposal.face', {
          slot: t(`type.slots.${change.slot}`),
          before: change.before,
          after: change.after,
        })}
      </li>
    )
  }
  if (change.kind === 'name')
    return <li className="text-sm">{t('proposal.name', { name: change.after })}</li>
  return <li className="text-sm">{t('proposal.other')}</li>
}

const TAKEN_KINDS = [
  ['assets/', 'logo'],
  ['fonts/', 'fonts'],
  ['templates/', 'templates'],
] as const

function TakenFiles({ paths }: { paths: readonly string[] }): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const kinds = TAKEN_KINDS.filter(([folder]) => paths.some((path) => path.startsWith(folder)))
  if (kinds.length === 0) return null
  return (
    <p className="text-sm" data-testid="design-system-proposal-files">
      {t('proposal.files', { files: kinds.map(([, kind]) => t(`proposal.fileKinds.${kind}`)).join(', ') })}
    </p>
  )
}

/** A proposed design-system-create or design-system-update, shown as the look it makes and what changes. */
export function DesignSystemProposalReceipt({
  proposalId,
  title,
  operation,
  input,
}: {
  proposalId: string
  title: string
  operation: string
  input: Record<string, unknown>
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const shownOperation = proposal?.payload.operation ?? operation
  const shownInput = proposal?.payload.input ?? input
  const proposed = useMemo(
    () => proposedDesignOf(shownOperation, shownInput),
    [shownOperation, shownInput]
  )
  const shownTitle = proposed?.design
    ? t(proposed.updatedId ? 'proposal.updatedTitle' : 'proposal.createdTitle', { name: proposed.design.name })
    : (proposal?.payload.summary ?? title)
  const beforeId = proposed?.updatedId ?? proposed?.from ?? null
  const [before, setBefore] = useState<Before>({ status: 'reading' })
  const [detailsOpen, setDetailsOpen] = useState(false)
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  const inChat = useChatStore((state) => state.currentConversation !== null)
  const earlier = useChatStore((state) =>
    followedByNewerDraft(state.currentConversation?.messages ?? [], proposalId)
  )
  const [earlierOpen, setEarlierOpen] = useState(false)

  useEffect(() => {
    if (!beforeId) return
    let current = true
    getDesignSystem(beforeId)
      .then((system) => current && setBefore({ status: 'read', system }))
      .catch(() => current && setBefore({ status: 'unreadable' }))
    return () => {
      current = false
    }
  }, [beforeId])

  const after = useMemo(() => {
    const read = before.status === 'read' ? before.system.design : null
    if (!proposed?.design) return read
    return read ? (followAccent(read, proposed.design) as DesignJson) : proposed.design
  }, [before, proposed])
  const changes =
    before.status === 'read' && after ? changesBetween(before.system.design, after) : []
  const readmeChanges =
    proposed?.readme !== null &&
    proposed?.readme !== undefined &&
    (before.status !== 'read' || proposed.readme !== (before.system.readme ?? ''))
  const needsDetails =
    readmeChanges ||
    changes.some((change) => change.kind === 'other') ||
    before.status === 'unreadable'

  if (earlier && !earlierOpen && (proposal?.status ?? 'proposed') === 'proposed') {
    return (
      <div
        className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        data-testid="design-system-earlier-draft"
      >
        <span>{t('proposal.earlier')}</span>
        <Button
          data-attr="appearance-proposal-earlier"
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => setEarlierOpen(true)}
        >
          {t('proposal.showEarlier')}
        </Button>
      </div>
    )
  }

  return (
    <ProposalReceipt
      server={server}
      eyebrow={<SectionLabel>{t('proposal.eyebrow')}</SectionLabel>}
      title={shownTitle}
      open={
        <div className="flex flex-col gap-4 sm:flex-row" data-testid="design-system-proposal">
          <div className="flex w-full max-w-56 shrink-0 flex-col gap-3">
            {after ? (
              <>
                <DesignSystemSamplePage design={after} />
                <DesignSystemSampleSlide design={after} />
              </>
            ) : (
              <Skeleton className="aspect-[210/297] w-full" />
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <SectionLabel as="h4">
              {shownOperation === 'design-system-create'
                ? t('proposal.created')
                : t('proposal.changes')}
            </SectionLabel>
            {before.status === 'reading' ? (
              <Skeleton className="h-16 w-full" />
            ) : changes.length > 0 ? (
              <ul className="flex flex-col gap-1.5">
                {changes.map((change, index) => (
                  <ChangeRow key={index} change={change} />
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t('proposal.sameLook')}</p>
            )}
            <TakenFiles paths={proposed?.takenPaths ?? []} />
            {readmeChanges ? <p className="text-sm">{t('proposal.readme')}</p> : null}
            {needsDetails ? (
              <div className="flex flex-col gap-2">
                <div>
                  <Button
                    data-attr="appearance-proposal-details"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    aria-expanded={detailsOpen}
                    onClick={() => setDetailsOpen((open) => !open)}
                  >
                    {detailsOpen ? t('proposal.hideDetails') : t('proposal.showDetails')}
                  </Button>
                </div>
                {detailsOpen ? (
                  <pre
                    className="bg-muted max-h-64 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap"
                    data-testid="design-system-proposal-details"
                  >
                    {[
                      proposed?.readme ?? '',
                      proposed?.design ? JSON.stringify(proposed.design, null, 2) : '',
                    ]
                      .filter(Boolean)
                      .join('\n\n')}
                  </pre>
                ) : null}
              </div>
            ) : null}
            {inChat ? (
              <div>
                <Button
                  data-attr="appearance-proposal-revise"
                  variant="ghost"
                  size="sm"
                  onClick={() => setComposerPrefill(t('proposal.revisePrompt'))}
                >
                  <MessageSquare className="size-4" aria-hidden />
                  {t('proposal.revise')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      }
      accept={{ label: t('proposal.accept'), working: t('proposal.accepting') }}
      acceptBlocked={needsDetails && !detailsOpen ? t('proposal.readFirst') : undefined}
      headline={(decided) => {
        switch (decided.status) {
          case 'applied':
          case 'partially_applied':
            return t('proposal.applied')
          case 'failed':
            return t('proposal.failed')
          default:
            return t('proposal.dismissed')
        }
      }}
      decidedBody={(decided) => <FailureReasons results={decided.results} />}
    />
  )
}
