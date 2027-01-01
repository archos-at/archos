'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { CommentPin } from '@/components/ui/comment-pin'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Input } from '@/components/ui/input'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import type { OperationName } from '@/lib/agent-api/catalog'
import { formatCalendarDay, localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import { callTool, tellAssistant, ToolRefusal } from '../host/call-tool'
import { AskAbout } from '../host/ask-about'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { usePresses } from '../host/presses'
import { PointSheet } from './point-sheet'
import {
  changedPointOf,
  DECISION_STATUS,
  decisionsOn,
  isClosed,
  isLate,
  nextPageCall,
  onSameSheet,
  pointsOfResult,
  type Decision,
  type LoosePoint,
  type Point,
  type PointPage,
} from './points-of-result'

const TOOLS = { list: 'project-annotation-list', update: 'open-points-update' } as const satisfies { list: OperationName; update: AppToolName }

const FIRST_POINTS = 6

export function OpenPointsView({ app, input, result }: Pick<ViewProps, 'app' | 'input' | 'result'>) {
  const first = useMemo(() => (result ? pointsOfResult(result) : null), [result])
  if (!result) return <Waiting />
  if (!first) return <Unreadable />
  return <Points app={app} input={input} first={first} />
}

function Points({ app, input, first }: Pick<ViewProps, 'app' | 'input'> & { first: PointPage }) {
  const t = useTranslations(mcpAppsCopy)
  const [{ points, nextCursor }, setList] = useState(first)
  const { loose, looseNotListed } = first
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState(false)
  const [all, setAll] = useState(false)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const decided = useRef(new Map<string, string>())
  const next = nextCursor ? nextPageCall(input, nextCursor) : null

  const readMore = async () => {
    if (!next) return
    setReading(true)
    setUnread(false)
    try {
      const page = pointsOfResult(await callTool(app, TOOLS.list, next))
      if (!page) throw new Error('The next points could not be read')
      setList((held) => ({ ...held, points: [...held.points, ...page.points], nextCursor: page.nextCursor }))
    } catch {
      setUnread(true)
    } finally {
      setReading(false)
    }
  }

  const settled = (point: Point) => {
    setList((held) => ({ ...held, points: held.points.map((one) => (one.id === point.id ? point : one)) }))
    decided.current.set(point.id, `Point #${point.number} on "${point.documentName}" (${point.id}) is now ${point.status}.`)
    void tellAssistant(app, `The person decided on the list of open points: ${[...decided.current.values()].join(' ')}`)
  }

  if (points.length + loose.length + looseNotListed === 0) return <Notice testId="open-points-none">{t('openPoints.none')}</Notice>
  const current = points.find((point) => point.id === currentId) ?? points.at(0)
  const shown = all ? points : points.slice(0, FIRST_POINTS)
  const shownLoose = all ? loose : loose.slice(0, FIRST_POINTS)
  const oneSheet = points.every((point) => current && onSameSheet(point, current))
  const waiting = [...points, ...loose].filter((point) => !isClosed(point)).length
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-page-title font-medium text-balance tabular-nums" aria-live="polite">
        {nextCursor || looseNotListed > 0 ? t('openPoints.title') : waiting === 0 ? t('openPoints.settled') : t('openPoints.waiting', { count: waiting })}
      </h1>
      {current && (
        <>
          <PointSheet key={`${current.documentId}|${current.page}`} app={app} points={points.filter((point) => onSameSheet(point, current))} current={current} onPick={(point) => setCurrentId(point.id)} />
          <ul className="flex flex-col gap-1" data-testid="open-points-list">
            {shown.map((point) => (
              <PointRow key={point.id} app={app} point={point} current={point.id === current.id} saysPlace={!oneSheet} onPick={() => setCurrentId(point.id)} onChanged={settled} />
            ))}
          </ul>
        </>
      )}
      {unread && <Notice>{t('openPoints.unread')}</Notice>}
      {shown.length < points.length || shownLoose.length < loose.length ? (
        <Button variant="secondary" size="sm" className="self-start" data-testid="open-points-all" onClick={() => setAll(true)}>
          {t('openPoints.all', { count: points.length + loose.length })}
        </Button>
      ) : (
        next && (
          <Button variant="secondary" size="sm" className="self-start" data-testid="open-points-more" loading={reading} onClick={() => void readMore()}>
            {t('openPoints.more')}
          </Button>
        )
      )}
      {(loose.length > 0 || looseNotListed > 0) && (
        <section className="flex flex-col gap-1">
          <h2 className="text-muted-foreground px-3 text-xs font-medium">{t('openPoints.onNoDocument')}</h2>
          <ul className="flex flex-col gap-1" data-testid="open-points-loose">
            {shownLoose.map((point) => (
              <LooseRow key={point.id} app={app} point={point} />
            ))}
          </ul>
          {looseNotListed > 0 && <p className="text-muted-foreground px-3 text-xs">{t('openPoints.notListed', { count: looseNotListed })}</p>}
        </section>
      )}
    </div>
  )
}

function LooseRow({ app, point }: { app: ViewProps['app']; point: LoosePoint }) {
  const t = useTranslations(mcpAppsCopy)
  const { url } = point
  return (
    <li className="rounded-surface flex flex-wrap items-start gap-x-4 gap-y-2 p-3" data-testid="open-point-loose" data-status={point.status}>
      <span className={cn('flex min-w-0 flex-1 basis-64 flex-col gap-0.5', isClosed(point) && 'text-muted-foreground')}>
        <span className="text-sm break-words text-pretty">{point.body}</span>
        <Facts point={point} place={null} />
      </span>
      {url && (
        <Button variant="secondary" size="sm" data-testid="open-point-loose-open" onClick={() => void app.openLink({ url })}>
          {t('openPoints.open')}
        </Button>
      )}
    </li>
  )
}

interface PointRowProps {
  app: ViewProps['app']
  point: Point
  current: boolean
  /** Off where every point stands on the sheet drawn above. */
  saysPlace: boolean
  onPick: () => void
  onChanged: (point: Point) => void
}

function PointRow({ app, point, current, saysPlace, onPick, onChanged }: PointRowProps) {
  const t = useTranslations(mcpAppsCopy)
  const presses = usePresses()
  const [deciding, setDeciding] = useState<Decision | null>(null)
  const closed = isClosed(point)
  return (
    <li
      className={cn('rounded-surface hover:bg-hover flex flex-col gap-2 p-3 transition-colors duration-quick', current && 'bg-desk hover:bg-desk')}
      data-testid="open-point"
      data-status={point.status}
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <button
          type="button"
          aria-pressed={current}
          aria-label={t('openPoints.show', { number: point.number })}
          data-testid="open-point-show"
          onClick={onPick}
          className={cn('rounded-control flex min-w-0 flex-1 basis-64 items-start gap-3 text-left', FOCUS_RING)}
        >
          <CommentPin as="span" onPlan number={point.number} done={point.status === 'resolved'} proposed={point.status === 'proposed'} active={current} className="shrink-0" />
          <span className={cn('flex min-w-0 flex-col gap-0.5', closed && 'text-muted-foreground')}>
            {point.title && <strong className="text-sm font-medium">{point.title}</strong>}
            <span className="text-sm break-words text-pretty">{point.body}</span>
            <Facts point={point} place={saysPlace ? t('openPoints.place', { document: point.documentName, page: point.page }) : null} />
          </span>
        </button>
        {presses && !deciding && (
          <div className="flex shrink-0 gap-1 max-sm:pl-9">
            {decisionsOn(point).map((decision) => (
              <Button
                key={decision}
                data-testid={`open-point-${decision}`}
                size="sm"
                variant={decision === 'dismiss' || decision === 'reopen' ? 'ghost' : 'secondary'}
                onClick={() => {
                  onPick()
                  setDeciding(decision)
                }}
              >
                {t(`openPoints.decision.${decision}`)}
              </Button>
            ))}
          </div>
        )}
      </div>
      <Arrival evenly>
        {current && !deciding && !closed && (
          <div className="pl-9">
            <AskAbout app={app} question={t('openPoints.askAbout', { number: point.number, place: t('openPoints.place', { document: point.documentName, page: point.page }), body: point.body })} />
          </div>
        )}
      </Arrival>
      <Arrival>
        {deciding && (
          <DecisionNote
            app={app}
            point={point}
            decision={deciding}
            onDone={(changed) => {
              setDeciding(null)
              if (changed) onChanged(changed)
            }}
          />
        )}
      </Arrival>
    </li>
  )
}

function Facts({ point, place }: { point: Pick<Point, 'status' | 'assigneeName' | 'dueOn'>; place: string | null }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const late = isLate(point, localCalendarDay())
  const facts = [place, point.assigneeName].filter(Boolean)
  return (
    <span className="text-muted-foreground text-xs break-words">
      {t(`openPoints.status.${point.status}`)}
      {facts.map((fact) => ` · ${fact}`).join('')}
      {point.dueOn && (
        <span className={cn(late && 'text-warning font-medium')}>
          {' · '}
          {t(late ? 'openPoints.late' : 'openPoints.due', { date: formatCalendarDay(point.dueOn, locale) })}
        </span>
      )}
    </span>
  )
}

interface DecisionNoteProps {
  app: ViewProps['app']
  point: Point
  decision: Decision
  onDone: (changed: Point | null) => void
}

function DecisionNote({ app, point, decision, onDone }: DecisionNoteProps) {
  const t = useTranslations(mcpAppsCopy)
  const id = useId()
  const [note, setNote] = useState(() => t(`openPoints.note.${decision}`))
  const [saving, setSaving] = useState(false)
  const [refused, setRefused] = useState<'changed' | 'failed' | null>(null)

  const save = async () => {
    if (note.trim() === '' || saving) return
    setSaving(true)
    setRefused(null)
    try {
      const answer = await callTool(app, TOOLS.update, {
        documentId: point.documentId,
        id: point.id,
        status: DECISION_STATUS[decision],
        expectedStatus: point.status,
        note: note.trim(),
      })
      onDone({ ...point, ...(changedPointOf(answer) ?? { status: DECISION_STATUS[decision] }) })
    } catch (error) {
      setRefused(error instanceof ToolRefusal && error.status === 409 ? 'changed' : 'failed')
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5 pl-9" data-testid="open-point-note">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {t('openPoints.noteLabel')}
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={id}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) void save()
            if (event.key === 'Escape') onDone(null)
          }}
          onFocus={(event) => event.target.select()}
          autoFocus
          className="min-w-0 flex-1 basis-56"
        />
        <Button type="button" size="field" data-testid="open-point-save" loading={saving} disabled={note.trim() === ''} onClick={() => void save()}>
          {t(`openPoints.decision.${decision}`)}
        </Button>
        <Button type="button" size="field" data-testid="open-point-cancel" variant="ghost" disabled={saving} onClick={() => onDone(null)}>
          {t('openPoints.cancel')}
        </Button>
      </div>
      <Arrival>
        {refused && (
          <p role="alert" className="text-destructive text-sm">
            {t(`openPoints.refused.${refused}`)}
          </p>
        )}
      </Arrival>
    </div>
  )
}
