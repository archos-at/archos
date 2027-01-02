'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
import {
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'
import { cadCopy } from '@/i18n/namespaces/cad'
import { countedRows, elementsIn } from '@/lib/cad/change-selection'
import { valuesByProperty, type CadIdentities } from '@/lib/cad/picture'
import type { CadChangeState } from '@/lib/cad/wire'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { GlyphSwap } from '@/components/motion/swap'
import { Arrival } from '@/components/motion/height-arrival'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { toldBy, ToldFieldsProvider } from '../hooks/told-fields'
import { useElementWords } from '../hooks/use-element-words'
import { alsoChangedOf, decisionOf, type ChangeOnCard } from '../lib/change-decision'
import {
  askedRows,
  computedRows,
  EACH_AT_MOST,
  groupChanges,
  guidsOf,
  toldOneByOne,
  readable,
} from '../lib/change-table'
import { ChangeDeviations } from './change-deviations'
import { ChangeGroups } from './change-groups'
import { deviationsOf, takenOf } from '../lib/deviations'
import { keptTogether } from '../lib/values'
import { ChangeKinds } from './change-kinds'
import { ChangePicture, hasPicture, TakeAllIn } from './change-picture'
import { LeftBehind } from './change-left-behind'
import { LeftOutList } from './change-reasons'
import { AppliedReport, Cautions, ConflictList, ConflictNames, Measured, WhatItWrites, WhatToWeigh } from './change-report'
import { StepsThatRan } from './change-steps'
import { ChangeRows } from './change-table'
import { ShowInModel } from './show-in-model'
import type { StoryView } from './story-picture'

export type AskAgent = (text: string) => void

const NO_IDENTITIES: CadIdentities = {}

type SettledState = Exclude<CadChangeState, 'applying' | 'previewed'>

const STATE_GLYPH: Record<
  SettledState,
  { icon: LucideIcon; ink: string }
> = {
  applied: { icon: CircleCheck, ink: 'text-success' },
  refused: { icon: CircleSlash, ink: 'text-muted-foreground' },
  unknown: { icon: CircleHelp, ink: 'text-warning' },
  superseded: { icon: CircleSlash, ink: 'text-muted-foreground' },
  dismissed: { icon: CircleSlash, ink: 'text-muted-foreground' },
  withdrawn: { icon: CircleSlash, ink: 'text-muted-foreground' },
}

function ChangeStateGlyph({
  state,
  className,
}: {
  state: SettledState | 'applying'
  className?: string
}): JSX.Element {
  if (state === 'applying')
    return (
      <Spinner size="sm" aria-hidden className={cn('text-muted-foreground shrink-0', className)} />
    )
  const { icon: Icon, ink } = STATE_GLYPH[state]
  return <Icon className={cn('size-4 shrink-0', ink, className)} aria-hidden />
}

export interface ChangeBodyProps {
  change: ChangeOnCard
  selection?: ChangeSelection
  onAsk?: AskAgent
  onChanged?: () => void | Promise<void>
}

/** The change at a glance: one sentence, what speaks for a second look, and its drawing. */
export function ChangeBody({ change, selection, onAsk, onChanged }: ChangeBodyProps): JSX.Element {
  return (
    <ChangeFrame change={change}>
      <Lead change={change} selection={selection} onAsk={onAsk} />
      {(change.status === 'applying' || change.status === 'applied') && !change.revertedBy && <StepsThatRan change={change} />}
      <Outcome change={change} onChanged={onChanged} onAsk={onAsk} />
      {change.status !== 'applied' && <NextStep change={change} onAsk={onAsk} />}
      <Part name="picture"><Drawing change={change} selection={selection} /></Part>
    </ChangeFrame>
  )
}

export function ChangeLead({ change, selection, onAsk }: Pick<ChangeBodyProps, 'change' | 'selection' | 'onAsk'>): JSX.Element {
  return (
    <ChangeFrame change={change}>
      <Lead change={change} selection={selection} onAsk={onAsk} />
    </ChangeFrame>
  )
}

export function ChangeDrawing({ change, selection }: Pick<ChangeBodyProps, 'change' | 'selection'>): JSX.Element | null {
  const told = useMemo(() => toldBy(change), [change])
  if (!isDrawn(change, selection)) return null
  return (
    <ToldFieldsProvider value={told}>
      <div className="flex min-w-0 flex-col gap-3" data-card-part="picture" {...MODEL_CONTENT}>
        <Drawing change={change} selection={selection} />
      </div>
    </ToldFieldsProvider>
  )
}

function Part({ name, children }: { name: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-3 empty:hidden" data-card-part={name}>
      {children}
    </div>
  )
}

function ChangeFrame({ change, children }: { change: ChangeOnCard; children: ReactNode }): JSX.Element {
  const told = useMemo(() => toldBy(change), [change])
  return (
    <ToldFieldsProvider value={told}>
      <div className="flex min-w-0 flex-col gap-3" data-testid="cad-change" data-status={change.status} {...MODEL_CONTENT}>
        {children}
      </div>
    </ToldFieldsProvider>
  )
}

function Lead({ change, selection, onAsk }: Pick<ChangeBodyProps, 'change' | 'selection' | 'onAsk'>): JSX.Element {
  const t = useTranslations(cadCopy)
  const { status, changes } = change
  const rows = selection?.kept ?? changes
  return (
    <>
      <ChangeHeadline change={change} selection={selection} />
      {status !== 'previewed' && <WhatItWas change={change} />}
      {status === 'applied' && !change.revertedBy && <ChangeDeviations change={change} />}
      {(status === 'previewed' || status === 'applying') && <ChangeKinds rows={rows} isDrawn={isDrawn(change, selection)} />}
      <WaitingForPerson change={change} />
      {changes.length === 0 && <p className="text-sm">{t('change.none')}</p>}
      {status === 'previewed' && (
        <div className="flex flex-col gap-1.5 empty:hidden">
          {!isDrawn(change, selection) && <WhatItWrites change={change} rows={rows} />}
          <LeftBehind change={change} rows={rows} selection={selection} onAsk={onAsk} />
          <WhatToWeigh change={change} rows={rows} selection={selection} />
        </div>
      )}
    </>
  )
}

function Drawing({ change, selection }: Pick<ChangeBodyProps, 'change' | 'selection'>): JSX.Element | null {
  if (!isDrawn(change, selection)) return null
  return (
    <>
      <ChangePicture
        change={change}
        selection={selection}
        action={(view) => <ShowChange change={change} selection={selection} view={view} />}
      />
      {change.status === 'previewed' && (
        <div className="flex flex-col gap-1.5 empty:hidden">
          <WhatItWrites change={change} rows={selection?.kept ?? change.changes} />
        </div>
      )}
    </>
  )
}

function WhatItWas({ change }: Pick<ChangeBodyProps, 'change'>): JSX.Element {
  const t = useTranslations(cadCopy)
  const { title, changes, leftOutByPerson, status, revertedBy } = change
  const sentence = withoutCount(title, elementsIn(changes) + leftOutByPerson.length)
  const said = status === 'applied' && !revertedBy ? t('change.approved', { change: sentence }) : leftOutByPerson.length > 0 ? sentence : title
  return <p data-card-part={`about ${status}`} className="text-muted-foreground -mt-2 text-sm [overflow-wrap:anywhere] text-pretty hyphens-auto [hyphenate-limit-chars:8_4_4]">{keptTogether(said)}</p>
}

function WaitingForPerson({ change }: Pick<ChangeBodyProps, 'change'>): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (change.status !== 'applying' && !change.waiting) return null
  return (
    <div role="status" className="empty:hidden" data-testid="cad-waiting">
      {change.waiting && <p className="text-sm text-pretty">{t(`change.waiting.${change.waiting}`)}</p>}
    </div>
  )
}

const isDrawn = (change: ChangeOnCard, selection?: ChangeSelection): boolean => isPictured(change) && hasPicture(change, selection?.kept)

const isPictured = (change: ChangeOnCard): boolean =>
  change.status === 'refused' ? decisionOf(change).conflicts.length > 0 : change.status !== 'unknown'

function ShowChange({
  change: { projectId, id, status, changes },
  selection,
  view,
}: Pick<ChangeBodyProps, 'change' | 'selection'> & { view?: StoryView }): JSX.Element {
  const kept = selection?.kept ?? changes
  const guids = useMemo(
    () => guidsOf(askedRows(kept).filter((row) => status !== 'applied' || row.action !== 'delete')),
    [kept, status]
  )
  return <ShowInModel projectId={projectId} changeId={id} guids={guids} view={view} quiet />
}

export const STATE_LINE = 'scroll-mb-4 scroll-mt-[calc(var(--chat-toolbar-clear,4.5rem)+1rem)]'

function ChangeHeadline({
  change,
  selection,
}: Pick<ChangeBodyProps, 'change' | 'selection'>): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { locale } = useLocale()
  const { status, title, changes, outcome } = change
  const { revertedBy } = decisionOf(change)
  const total = elementsIn(changes)
  const count = selection?.elements ?? total
  const sentence = withoutCount(title, total)
  const counted = sentence !== title
  if (status === 'previewed')
    return (
      <div role="status" data-card-state="" data-card-look="title" className={cn(STATE_LINE, 'text-section [overflow-wrap:anywhere] text-pretty hyphens-auto [hyphenate-limit-chars:8_4_4]')}>
        {counted && (
          <span className="mr-1.5 text-3xl leading-none font-semibold tabular-nums">
            {formatCount(count, locale)}
          </span>
        )}
        {keptTogether(sentence)}
      </div>
    )
  const named = countedRows(changes)
  const unannounced = status === 'applied' && !revertedBy ? elementsIn(alsoChangedOf(change).unexpected) : 0
  const taken = status === 'applied' ? takenOf(change).elements : null
  const planned = revertedBy
    ? t('change.takenBack')
    : status === 'applied'
      ? taken !== null && taken < total
        ? t('change.donePart', { elements: words.countedPart(named, taken, total) })
        : outcome?.missed?.length
          ? t('change.donePartly')
          : (outcome?.unverified ?? 0) > 0
            ? t('change.doneUnconfirmed')
          : total === 0 || !words.countable(named)
            ? t('change.doneAll')
            : t('change.done', { elements: words.counted(named, total) })
      : t(`change.states.${status}`)
  const said = unannounced > 0 ? t('change.andUnannounced', { planned, count: unannounced }) : planned
  return (
    <>
    <div className={cn(STATE_LINE, 'flex min-w-0 items-start gap-2')} role="status" data-card-state="" data-card-part={`state ${revertedBy ? 'reverted' : status}`}>
      <GlyphSwap name={revertedBy ? 'reverted' : status} className="h-[1lh] items-center text-section">
        {revertedBy ? (
          <Undo2 className="text-muted-foreground size-5 shrink-0" aria-hidden />
        ) : (
          <ChangeStateGlyph
            state={status === 'applied' && ((outcome?.unverified ?? 0) > 0 || unannounced > 0) ? 'unknown' : status}
            className="size-5"
          />
        )}
      </GlyphSwap>
      <p className="text-section min-w-0 text-balance tabular-nums [overflow-wrap:anywhere]">
        {said}
      </p>
    </div>
    </>
  )
}

/** The number stands large before the sentence, so the sentence does not repeat it. */
function withoutCount(title: string, count: number): string {
  const [first, ...rest] = title.split(' ')
  return String(count) === first ? rest.join(' ') : title
}

/** Everything about the change in words, for whoever wants to read it. */
export function ChangeDetails({
  change,
  selection,
}: Pick<ChangeBodyProps, 'change' | 'selection'>): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { id, projectId, status, changes, outcome } = change
  const { leftOut, revertedBy, reason, conflicts, plan } = decisionOf(change)
  const planned = isPictured(change) && plan !== null
  const told = useMemo(() => toldBy(change), [change])
  const rows = useMemo(() => readable(askedRows(changes)), [changes])
  const groups = useMemo(() => groupChanges(rows), [rows])
  const kept = selection?.kept ?? changes
  const computed = useMemo(() => groupChanges(readable(computedRows(kept))), [kept])
  const identities = change.picture?.identities ?? NO_IDENTITIES
  const { along, also } = useMemo(() => {
    const { followed, moreOfTheChangedElements: own, unexpected } = alsoChangedOf(change)
    return {
      along: groupChanges(readable(followed)),
      also: groupChanges(readable([...own, ...unexpected])),
    }
  }, [change])
  if (changes.length === 0) return null
  return (
    <ToldFieldsProvider value={told}>
      <Collapsible className="group/details flex min-w-0 flex-col" data-card-part={`details ${status}`} data-testid="cad-change-details" {...MODEL_CONTENT}>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground -ml-2 self-start px-2"
            data-attr="cad-change-details"
          >
            <ChevronRight
              className="duration-quick transition-transform ease-out group-data-[state=open]/details:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            {t('change.details')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex min-w-0 flex-col gap-3 pt-2">
            {reason && (
              <p className="text-muted-foreground text-sm [overflow-wrap:anywhere] text-pretty">
                {reason}
              </p>
            )}
            {status !== 'previewed' && change.cautions.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="text-meta text-muted-foreground" aria-hidden>
                  {t('change.cautions')}
                </p>
                <Cautions cautions={change.cautions} />
              </div>
            )}
            <ConflictList conflicts={conflicts} />
            {status === 'applied' && !revertedBy && <Measured change={change} />}
            <ChangeGroups
              projectId={projectId}
              changeId={id}
              groups={groups}
              status={status}
              selection={selection}
            />
            <LeftOutList leftOut={leftOut} />
            {!planned && <ShowChange change={change} selection={selection} />}
            {!groups.every((group) => toldOneByOne(group) && group.rows.length <= EACH_AT_MOST) && (
              <ChangeRows
                projectId={projectId}
                changeId={id}
                groups={groups}
                count={rows.length}
                selection={selection}
              />
            )}
            <Arrival>{selection && selection.takenOut > 0 && <TakenOut selection={selection} />}</Arrival>
            {computed.length > 0 && (
              <div className="flex flex-col gap-2" data-testid="cad-computed-along">
                <p className="text-name">{t('change.computedHead')}</p>
                <ChangeGroups projectId={projectId} changeId={`${id}:computed`} groups={computed} status={status} among={kept} />
              </div>
            )}
            <Identities identities={identities} />
            {[
              { head: t('change.followedHead'), key: 'along', groups: along },
              { head: t('change.alsoChangedHead'), key: 'also', groups: also },
            ].map(
              (part) =>
                part.groups.length > 0 && (
                  <div key={part.key} className="flex flex-col gap-2">
                    <p className="text-name">{part.head}</p>
                    <ChangeGroups
                      projectId={projectId}
                      changeId={`${id}:${part.key}`}
                      groups={part.groups}
                      status={status}
                    />
                  </div>
                )
            )}
            {outcome?.undoName && !revertedBy && (
              <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">
                {t('change.undoName', { name: outcome.undoName })}
              </p>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </ToldFieldsProvider>
  )
}

function Identities({ identities }: { identities: CadIdentities }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { locale } = useLocale()
  const properties = useMemo(() => valuesByProperty(identities), [identities])
  if (properties.length === 0) return null
  return (
    <div className="flex flex-col gap-2" data-testid="cad-identities-along">
      <p className="text-name">{t('change.identitiesHead')}</p>
      <ul className="flex flex-col gap-0.5 text-sm" data-testid="cad-identities">
        {properties.map(({ key, values }) => (
          <li key={key} className="text-pretty [overflow-wrap:anywhere] tabular-nums">
            {t('change.identity', {
              name: words.field(key),
              values: values.map(({ value, elements }) => t('change.valueCount', { value, shown: formatCount(elements, locale) })).join(', '),
            })}
          </li>
        ))}
      </ul>
    </div>
  )
}

function TakenOut({ selection }: { selection: ChangeSelection }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm">
      <p role="status" className="text-muted-foreground tabular-nums">
        {t('change.takenOut', { count: selection.takenOut })}
      </p>
      <TakeAllIn selection={selection}>{t('change.takeAllIn')}</TakeAllIn>
    </div>
  )
}

function Outcome({
  change,
  onChanged,
  onAsk,
}: Pick<ChangeBodyProps, 'change' | 'onChanged' | 'onAsk'>): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { status, outcome } = change
  const turned = useTurnedSinceShown(status)
  if (status === 'applied')
    return (
      <div className={cn(turned && 'arrives', 'empty:hidden')}>
        <AppliedReport change={change} onChanged={onChanged} nextStep={<NextStep change={change} onAsk={onAsk} />} />
      </div>
    )
  if (status === 'refused') {
    const { conflicts } = decisionOf(change)
    const untouched = outcome?.error?.changed === 'none'
    const drift = outcome?.error?.code === 'drift'
    return (
      <div className={cn(turned && 'arrives', 'flex flex-col gap-1 text-sm')}>
        {drift && conflicts.length > 0 ? (
          <ConflictNames conflicts={conflicts} />
        ) : outcome?.error?.code !== 'unavailable' && (
          <p>{t(drift ? 'change.drift' : 'change.refusedOther')}</p>
        )}
        <p className="text-muted-foreground">
          {t(untouched ? 'change.untouched' : 'change.maybeTouched')}
        </p>
      </div>
    )
  }
  if (status === 'unknown')
    return <p className={cn(turned && 'arrives', 'text-sm')}>{t('change.unknownBody')}</p>
  return null
}

function useTurnedSinceShown(status: ChangeOnCard['status']): boolean {
  const [shownAs] = useState(status)
  return status !== shownAs
}

const NEXT_STEPS = {
  partly: { attr: 'cad-change-finish', label: 'change.finish', ask: 'change.finishAsk' },
  refused: { attr: 'cad-change-propose-again', label: 'change.proposeAgain', ask: 'change.proposeAgainAsk' },
  unknown: { attr: 'cad-change-look-up', label: 'change.lookUp', ask: 'change.lookUpAsk' },
} as const

export function NextStep({
  change,
  onAsk,
}: {
  change: ChangeOnCard
  onAsk?: AskAgent
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { status, title, outcome, revertedBy } = change
  const turned = useTurnedSinceShown(status)
  const next = status === 'applied' && !revertedBy && (outcome?.missed?.length || deviationsOf(change).readsDifferently.length) ? 'partly' : status
  if (!onAsk || !(next === 'partly' || next === 'refused' || next === 'unknown')) return null
  const { attr, label, ask } = NEXT_STEPS[next]
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={cn(turned && 'arrives', 'self-start')}
      data-attr={attr}
      onClick={() => onAsk(t(ask, { title }))}
    >
      {t(label)}
    </Button>
  )
}
