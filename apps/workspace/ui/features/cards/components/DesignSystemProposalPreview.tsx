'use client'

import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import {
  designSystemFileUrl,
  getDesignSystem,
  type DesignSystemDetail,
} from '@/adapters/api/design-systems-client'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import {
  FontsShownElsewhere,
  LookStage,
  changesBetween,
  familiesNotDrawn,
  followedByNewerDraft,
  newestFileTitle,
  proposedDesignOf,
  useLogo,
  type DesignChange,
} from '@/features/design-systems'
import { useOfficeLook } from '@/features/design-systems/office-look'
import { useChatStore } from '@/features/chat/store'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { changedDesign } from '@/shared/design-systems/changed-design'
import { useServerProposal } from '../hooks/use-server-proposal'
import { DECISION_BUTTON } from './card-chrome'
import { ProposalReceipt } from './ProposalReceipt'
import { FailureReasons } from './FailureReasons'

type Before =
  { status: 'reading' } | { status: 'read'; system: DesignSystemDetail } | { status: 'unreadable' }

function Swatches({ colors }: { colors: readonly string[] }): JSX.Element {
  return (
    <span className="flex gap-0.5" aria-hidden>
      {colors.map((color, index) => (
        <span
          key={index}
          className="shadow-press inline-block size-4 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
      ))}
    </span>
  )
}

function Change({ change }: { change: DesignChange }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  if (change.kind === 'typeface')
    return <li>{t('proposal.typeface', { before: change.before, after: change.after })}</li>
  if (change.kind === 'language')
    return <li>{t('proposal.language', { what: t(`language.${change.axis}.title`), choice: t(`language.${change.axis}.${change.after}`) })}</li>
  const [before, after] =
    change.kind === 'color' ? [[change.before], [change.after]] : [change.before, change.after]
  const slot = change.kind === 'color' ? change.slot : 'series'
  return (
    <li className="flex items-center gap-1.5">
      {slot === 'accent' ? t('proposal.highlight') : t(`colors.slots.${slot}`)}
      <Swatches colors={before} />
      <ArrowRight className="text-muted-foreground size-3.5" aria-hidden />
      <Swatches colors={after} />
      <span className="sr-only">
        {t('proposal.colorChange', { before: before.join(', '), after: after.join(', ') })}
      </span>
    </li>
  )
}

const TAKEN_KINDS = [
  ['assets/', 'logo'],
  ['fonts/', 'fonts'],
  ['templates/', 'templates'],
] as const

/** The rules as sentences: the same words without the marks they are written in. */
const sentencesOf = (markdown: string): string[] =>
  markdown
    .split('\n')
    .filter((line) => line.trim() !== '' && !/^#\s/.test(line))
    .map((line) => line.replace(/^\s*(?:[-*]|#+)\s+/, '').replace(/`|\*\*/g, ''))

function Instructions({ text }: { text: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const [all, setAll] = useState(false)
  const linesRef = useRef<HTMLUListElement>(null)
  useHeightGlide(linesRef, all)
  const lines = sentencesOf(text)
  return (
    <div className="flex flex-col items-start gap-1 text-sm" data-testid="design-system-proposal-instructions">
      <p className="font-medium">{t('proposal.readme')}</p>
      <ul ref={linesRef} className="text-muted-foreground flex max-w-prose flex-col gap-1">
        {(all ? lines : lines.slice(0, 3)).map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
      {lines.length > 3 ? (
        <Button
          data-attr="appearance-proposal-details"
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? t('proposal.readmeLess') : t('proposal.readmeAll')}
        </Button>
      ) : null}
    </div>
  )
}

function WhatNext(): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const projectId = useChatStore((state) => state.projectId)
  const inChat = useChatStore((state) => state.currentConversation !== null)
  const file = useChatStore((state) => newestFileTitle(state.currentConversation?.messages ?? []))
  const [asked, setAsked] = useState(false)
  const ask = (text: string): void => {
    setAsked(true)
    useChatStore.getState().askThroughComposer(text)
  }
  const appearance = projectId
    ? `/app/projects/${encodeURIComponent(projectId)}/settings/design`
    : '/app/organization/design'
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {inChat && !asked ? (
        <Button
          size="sm"
          className={DECISION_BUTTON}
          data-attr="appearance-applied-try"
          onClick={() => ask(file ? t('proposal.againAsk', { file }) : t('proposal.sampleAsk'))}
        >
          <span className="truncate">{file ? t('proposal.again', { file }) : t('proposal.sample')}</span>
        </Button>
      ) : null}
      <Button asChild size="sm" variant="secondary" className={DECISION_BUTTON} data-attr="appearance-applied-open">
        <Link href={appearance}>{t('proposal.open')}</Link>
      </Button>
    </div>
  )
}

/** A drafted look, shown as the pages it makes, with everything it changes named under them. */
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
  const { locale } = useLocale()
  const { lookSaved } = useOfficeLook()
  const server = useServerProposal(proposalId, 'operation', (settled) => {
    if (settled.status === 'applied') lookSaved()
  })
  const { proposal } = server
  const shownOperation = proposal?.payload.operation ?? operation
  const shownInput = proposal?.payload.input ?? input
  const proposed = useMemo(
    () => proposedDesignOf(shownOperation, shownInput),
    [shownOperation, shownInput]
  )
  const beforeId = proposed?.updatedId ?? proposed?.from ?? null
  const [before, setBefore] = useState<Before>({ status: 'reading' })
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  const inChat = useChatStore((state) => state.currentConversation !== null)
  const earlier = useChatStore((state) =>
    followedByNewerDraft(state.currentConversation?.messages ?? [], proposalId)
  )
  const [earlierOpen, setEarlierOpen] = useState(false)
  const settled = proposal !== null && proposal.status !== 'proposed'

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
    return read ? changedDesign(read, proposed.design) : proposed.design
  }, [before, proposed])
  const held = before.status === 'read' ? before.system : null
  const logoPath = after?.assets.logo ?? null
  const logoFrom = proposed?.taken.find(({ path }) => path === logoPath)?.documentId
  const logo = useLogo(held && logoPath ? designSystemFileUrl(held.id, logoPath, logoFrom) : null, held?.revision)
  const name = after?.name ?? title
  const changes =
    before.status === 'read' && after ? changesBetween(before.system.design, after) : null
  const instructions =
    proposed?.readme &&
    before.status !== 'reading' &&
    (before.status !== 'read' || proposed.readme !== (before.system.readme ?? ''))
      ? proposed.readme
      : null
  const taken = TAKEN_KINDS.filter(([folder]) =>
    (proposed?.taken ?? []).some(({ path }) => path.startsWith(folder))
  )
  const listed = (words: string[]): string => new Intl.ListFormat(locale).format(words)

  if (earlier && !earlierOpen && !settled) {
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
          className="h-auto p-0 text-xs"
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
      bare
      prompt={null}
      open={
        <div className="flex flex-col gap-4" data-testid="design-system-proposal">
          <LookStage design={after} logo={logo} className="sm:p-5" />
          <h3 className="text-base font-medium text-balance">{t('proposal.title', { name })}</h3>
          <div className="flex flex-col gap-2 text-sm">
            {changes && changes.shown.length > 0 ? (
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {changes.shown.map((change, index) => (
                  <Change key={index} change={change} />
                ))}
              </ul>
            ) : null}
            {changes && changes.also.length > 0 ? (
              <p className="text-muted-foreground" data-testid="design-system-proposal-also">
                {t('proposal.also', { parts: listed(changes.also.map((part) => t(`proposal.parts.${part}`))) })}
              </p>
            ) : null}
            {taken.length > 0 ? (
              <p className="text-muted-foreground" data-testid="design-system-proposal-files">
                {t('proposal.files', { files: listed(taken.map(([, kind]) => t(`proposal.fileKinds.${kind}`))) })}
              </p>
            ) : null}
            {changes && changes.shown.length + changes.also.length === 0 ? (
              <p className="text-muted-foreground">{t('proposal.sameLook')}</p>
            ) : null}
            <FontsShownElsewhere families={after ? familiesNotDrawn(after) : []} />
          </div>
          {instructions ? <Instructions text={instructions} /> : null}
        </div>
      }
      accept={{ label: t('proposal.accept'), working: t('proposal.accepting') }}
      acceptBlocked={before.status === 'unreadable' ? t('proposal.unreadable') : undefined}
      dismissLabel={t('proposal.discard')}
      beside={
        inChat ? (
          <Button
            data-attr="appearance-proposal-revise"
            variant="secondary"
            size="sm"
            className={DECISION_BUTTON}
            onClick={() => setComposerPrefill(t('proposal.revisePrompt'))}
          >
            {t('proposal.revise')}
          </Button>
        ) : null
      }
      headline={(decided) => {
        switch (decided.status) {
          case 'applied':
          case 'partially_applied':
            return t('proposal.applied', { name })
          case 'failed':
            return t('proposal.failed')
          default:
            return t('proposal.dismissed')
        }
      }}
      decidedBody={(decided) =>
        decided.status === 'dismissed' ? null : (
          <div className="mt-3 flex flex-col gap-3">
            <LookStage design={after} logo={logo} className="sm:p-5" />
            <FailureReasons results={decided.results} />
            {decided.status === 'failed' ? null : <WhatNext />}
          </div>
        )
      }
    />
  )
}
