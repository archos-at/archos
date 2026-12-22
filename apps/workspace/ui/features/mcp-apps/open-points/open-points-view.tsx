'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import type { OperationName } from '@/lib/agent-api/catalog'
import { formatCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import { callTool, tellAssistant, ToolRefusal } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import {
  changedPointOf,
  DECISION_STATUS,
  decisionsOn,
  nextPageCall,
  pointsOfResult,
  type Decision,
  type Point,
  type PointPage,
} from './points-of-result'

const TOOLS = { list: 'project-annotation-list', update: 'open-points-update' } as const satisfies { list: OperationName; update: AppToolName }

export function OpenPointsView({ app, input, result }: Pick<ViewProps, 'app' | 'input' | 'result'>) {
  const first = useMemo(() => (result ? pointsOfResult(result) : null), [result])
  if (!result) return <Waiting />
  if (!first) return <Unreadable />
  return <Points app={app} input={input} first={first} />
}

function Points({ app, input, first }: Pick<ViewProps, 'app' | 'input'> & { first: PointPage }) {
  const t = useTranslations(mcpAppsCopy)
  const [{ points, nextCursor }, setList] = useState(first)
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState(false)
  const decided = useRef(new Map<string, string>())
  const next = nextCursor ? nextPageCall(input, nextCursor) : null

  const readMore = async () => {
    if (!next) return
    setReading(true)
    setUnread(false)
    try {
      const page = pointsOfResult(await callTool(app, TOOLS.list, next))
      if (!page) throw new Error('The next points could not be read')
      setList((held) => ({ points: [...held.points, ...page.points], nextCursor: page.nextCursor }))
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

  if (points.length === 0) return <Notice testId="open-points-none">{t('openPoints.none')}</Notice>
  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-border flex flex-col divide-y" data-testid="open-points-list">
        {points.map((point) => (
          <PointRow key={point.id} app={app} point={point} onChanged={settled} />
        ))}
      </ul>
      {unread && <Notice>{t('openPoints.unread')}</Notice>}
      {next && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="open-points-more" loading={reading} onClick={() => void readMore()}>
          {t('openPoints.more')}
        </Button>
      )}
    </div>
  )
}

function PointRow({ app, point, onChanged }: { app: ViewProps['app']; point: Point; onChanged: (point: Point) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const [deciding, setDeciding] = useState<Decision | null>(null)
  const closed = point.status === 'resolved' || point.status === 'dismissed'
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="open-point" data-status={point.status}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className={cn('flex min-w-0 flex-1 basis-64 flex-col gap-0.5', closed && 'text-muted-foreground')}>
          <p className="text-sm break-words">
            <span className="text-muted-foreground tabular-nums">#{point.number}</span> {point.title && <strong className="font-medium">{point.title}: </strong>}
            {point.body}
          </p>
          <Facts point={point} />
        </div>
        {!deciding && (
          <div className="flex shrink-0 gap-1">
            {decisionsOn(point).map((decision) => (
              <Button key={decision} data-testid={`open-point-${decision}`} size="sm" variant={decision === 'dismiss' ? 'ghost' : 'secondary'} onClick={() => setDeciding(decision)}>
                {t(`openPoints.decision.${decision}`)}
              </Button>
            ))}
          </div>
        )}
      </div>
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
    </li>
  )
}

function Facts({ point }: { point: Point }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const facts = [
    t(`openPoints.status.${point.status}`),
    t('openPoints.place', { document: point.documentName, page: point.page }),
    point.assigneeName,
    point.dueOn && t('openPoints.due', { date: formatCalendarDay(point.dueOn, locale) }),
  ]
  return <p className="text-muted-foreground text-xs break-words">{facts.filter(Boolean).join(' · ')}</p>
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
    <div className="flex flex-col gap-1.5" data-testid="open-point-note">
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
        <Button type="button" data-testid="open-point-save" loading={saving} disabled={note.trim() === ''} onClick={() => void save()}>
          {t(`openPoints.decision.${decision}`)}
        </Button>
        <Button type="button" data-testid="open-point-cancel" variant="ghost" disabled={saving} onClick={() => onDone(null)}>
          {t('openPoints.cancel')}
        </Button>
      </div>
      {refused && (
        <p role="alert" className="text-destructive text-sm">
          {t(`openPoints.refused.${refused}`)}
        </p>
      )}
    </div>
  )
}
