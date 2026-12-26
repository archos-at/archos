'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Zap } from 'lucide-react'
import { useAuth } from '@/adapters/auth'
import { getJob } from '@/adapters/api/jobs-client'
import { listPeopleWithAccess, type ProjectMember } from '@/adapters/api/project-members-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useChatStore } from '@/features/chat/store'
import { briefOf, browserTimezone, folderName, outputSummary, useNextRun, whenSummary } from '@/features/jobs'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime } from '@/lib/format'
import { BRIEF_SCOPES, filesAResult, type BriefScope, type TaskBrief, type TaskChoices } from '@/lib/tasks/brief'
import { runThreadHref } from '@/lib/tasks/run-display'
import type { TaskView } from '@/lib/tasks/task-wire'
import { useServerProposal } from '../hooks/use-server-proposal'
import { cn } from '@/lib/utils'
import { DECISION_BUTTON } from './card-chrome'
import { ProposalReceipt } from './ProposalReceipt'
import type { OperationReceiptProps } from './operation-receipts'
import {
  changedRows,
  createdTaskOf,
  paramOf,
  proposedTask,
  TASK_UPDATE_OPERATION,
  type ProposedTask,
  type TaskProposalRow,
} from './task-proposal'

function Row({ row, changed, children }: { row: TaskProposalRow; changed: ReadonlySet<TaskProposalRow>; children: ReactNode }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[6rem_minmax(0,1fr)]" data-testid={`task-proposal-${row}`}>
      <dt className="text-muted-foreground text-xs leading-5">{t(`brief.label.${row}`)}</dt>
      <dd className="text-foreground flex min-w-0 flex-col gap-1 text-sm leading-5 [overflow-wrap:anywhere]">
        {children}
        {changed.has(row) && (
          <Badge variant="warning" className="self-start">
            {t('brief.changed')}
          </Badge>
        )}
      </dd>
    </div>
  )
}

function Lines({ lines }: { lines: TaskBrief['rules'] }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <ul className="flex flex-col gap-1">
      {lines.map((line) => (
        <li key={line.text} className="flex flex-wrap items-center gap-x-2">
          {line.text}
          {line.assumed && <Badge variant="warning">{t('brief.assumed')}</Badge>}
        </li>
      ))}
    </ul>
  )
}

const maySign = (person: ProjectMember): boolean => person.officeAccess === true || person.role !== 'project-viewer'

function usePeople(projectId: string | null): readonly ProjectMember[] {
  const [people, setPeople] = useState<readonly ProjectMember[]>([])
  useEffect(() => {
    if (!projectId) return
    let current = true
    listPeopleWithAccess(projectId).then(
      (found) => current && setPeople(found),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [projectId])
  return people
}

function ApproverSelect({
  people,
  value,
  viewer,
  onChange,
  disabled,
}: {
  people: readonly ProjectMember[]
  value: string
  disabled: boolean
  viewer: { id: string; name: string | null } | null
  onChange: (userId: string) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const you = (name: string | null): string => (name ? t('brief.you', { name }) : t('brief.yourself'))
  const others = people
    .filter((person) => maySign(person) && person.userId !== viewer?.id)
    .map((person) => ({ id: person.userId, label: person.name }))
  const known = [...(viewer ? [{ id: viewer.id, label: you(viewer.name) }] : []), ...others]
  const options = known.some((person) => person.id === value) ? known : [...known, { id: value, label: t('brief.someone') }]
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger size="sm" aria-label={t('brief.label.approval')} className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((person) => (
          <SelectItem key={person.id} value={person.id}>
            {person.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function StartRow({ task, onAddSchedule }: { task: ProposedTask; onAddSchedule: (() => void) | null }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const next = useNextRun(task.scheduleCron, task.scheduleTimezone)
  if (task.scheduleCron || task.dueAt)
    return (
      <span>
        {whenSummary(tj, task, locale, { withTimezone: task.scheduleTimezone !== browserTimezone() })}
        {next && `, ${t('brief.nextRun', { when: formatAbsoluteTime(next.toISOString(), locale) })}`}
      </span>
    )
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {t('brief.onDemand')}
      {onAddSchedule && (
        <Button variant="link" size="sm" className="h-auto p-0" onClick={onAddSchedule} data-attr="task-proposal-add-schedule">
          {t('brief.addSchedule')}
        </Button>
      )}
    </span>
  )
}

function useTaskBefore(projectId: string | null, taskId: string | null): TaskView | null {
  const [before, setBefore] = useState<TaskView | null>(null)
  useEffect(() => {
    if (!projectId || !taskId) return
    let current = true
    getJob(projectId, taskId).then(
      (task) => current && setBefore(task),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [projectId, taskId])
  return before
}

/** An automation as it would be set up or changed, decided on this one card. */
export function TaskProposalReceipt({ proposalId, operation, input, title }: OperationReceiptProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { user } = useAuth()
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const shown = proposal?.payload.input ?? input
  const updates = (proposal?.payload.operation ?? operation) === TASK_UPDATE_OPERATION
  const projectId = paramOf(shown, 'id')
  const before = useTaskBefore(updates && proposal?.status === 'proposed' ? projectId : null, paramOf(shown, 'taskId'))
  const task = proposedTask(shown, before, browserTimezone())
  const { brief } = task
  const changed = changedRows(before, task)
  const inChat = useChatStore((state) => state.currentConversation !== null)

  const [approver, setApprover] = useState<string | null>(null)
  const [scope, setScope] = useState<BriefScope | null>(null)
  const owner = before?.createdBy ?? proposal?.onBehalfOf ?? user?.id ?? null
  const people = usePeople(brief && proposal?.status === 'proposed' ? projectId : null)
  const viewerHere = people.find((person) => person.userId === user?.id)
  const mayShareWithOffice = viewerHere?.officeAccess === true || viewerHere?.role === 'project-admin'
  const isOfficeWide = briefOf(before?.brief)?.scope === 'office'
  const mayBeOfficeWide = mayShareWithOffice || isOfficeWide
  const proposedScope = brief?.scope === 'office' && !mayBeOfficeWide ? 'project' : brief?.scope
  const shownScope = scope ?? proposedScope
  const onlyMine = shownScope === 'me'
  const named = approver ?? brief?.approverUserId ?? null
  const approverId = onlyMine && user?.id ? user.id : (named ?? owner)
  const choices: TaskChoices = {
    ...(onlyMine && named && user?.id ? { approverUserId: user.id } : approver ? { approverUserId: approver } : {}),
    ...(shownScope && (scope || shownScope !== brief?.scope) ? { scope: shownScope } : {}),
  }

  const name = task.name || title
  const created = createdTaskOf(proposal?.results?.[0]?.keptAnswer)
  const taskId = created?.taskId ?? paramOf(shown, 'taskId')
  const runHref = projectId && created?.run ? runThreadHref(projectId, created.run) : null
  const taskHref = projectId && taskId ? `/app/projects/${encodeURIComponent(projectId)}/automation?schedule=${encodeURIComponent(taskId)}` : null
  const pageHref = projectId ? `/app/projects/${encodeURIComponent(projectId)}/automation` : null
  const headline = { applied: updates ? 'updated' : created?.notStarted ? 'notStarted' : created?.run ? 'started' : 'created', dismissed: updates ? 'unchanged' : 'cancelled', failed: 'failed' } as const
  const chat = useChatStore.getState

  return (
    <ProposalReceipt
      server={server}
      title={name}
      leadingIcon={<Zap className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />}
      prompt={null}
      open={
        <dl className="flex flex-col gap-3">
          {task.prompt && (
            <Row row="task" changed={changed}>
              {task.prompt}
            </Row>
          )}
          <Row row="start" changed={changed}>
            <StartRow task={task} onAddSchedule={inChat && proposal?.canDecide ? () => chat().askThroughComposer(t('brief.askSchedule')) : null} />
          </Row>
          <Row row="basis" changed={changed}>
            {task.basis.length > 0 ? (
              <span className="flex flex-wrap gap-1.5">
                {task.basis.map((source) => (
                  <Chip key={source} variant="outline">
                    <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{source}</span>
                  </Chip>
                ))}
              </span>
            ) : (
              t('brief.wholeProject')
            )}
            {brief && brief.missing.length > 0 && <span className="text-warning">{t('brief.missing', { what: brief.missing.join(', ') })}</span>}
            {task.basis.length > 0 && <span className="text-muted-foreground text-xs">{t('brief.newest')}</span>}
          </Row>
          {brief && (
            <>
              <Row row="output" changed={changed}>
                {outputSummary(t, brief)}
                {brief.output.structure.length > 0 && (
                  <span className="text-muted-foreground text-xs">{brief.output.structure.join(', ')}</span>
                )}
              </Row>
              {brief.rules.length > 0 && (
                <Row row="rules" changed={changed}>
                  <Lines lines={brief.rules} />
                </Row>
              )}
              {brief.criteria.length > 0 && (
                <Row row="criteria" changed={changed}>
                  <Lines lines={brief.criteria} />
                </Row>
              )}
              {filesAResult(brief) && projectId && approverId && (
                <Row row="approval" changed={changed}>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ApproverSelect
                      people={people}
                      value={approverId}
                      viewer={user?.id ? { id: user.id, name: user.name ?? null } : null}
                      onChange={setApprover}
                      disabled={onlyMine}
                    />
                    <span className="text-muted-foreground text-xs">{t('brief.thenFiled', { folder: folderName(t, brief.folder) })}</span>
                  </span>
                </Row>
              )}
              <Row row="scope" changed={changed}>
                <ToggleGroup
                  type="single"
                  segmented
                  size="sm"
                  aria-label={t('brief.label.scope')}
                  value={shownScope}
                  onValueChange={(next: string) => {
                    const picked = BRIEF_SCOPES.find((one) => one === next)
                    if (picked) setScope(picked)
                  }}
                >
                  {BRIEF_SCOPES.map((one) => (
                    <ToggleGroupItem key={one} value={one} disabled={one === 'office' && !mayBeOfficeWide}>
                      {t(`brief.scope.${one}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {viewerHere && !mayBeOfficeWide && <span className="text-muted-foreground text-xs">{t('brief.officeNeedsAdmin')}</span>}
              </Row>
            </>
          )}
        </dl>
      }
      accept={
        updates
          ? { label: t('proposal.apply'), working: t('proposal.applying'), body: { task: choices } }
          : { label: t('proposal.createAndStart'), working: t('proposal.creating'), body: { task: { ...choices, start: true } } }
      }
      alternative={
        updates ? undefined : { label: t('proposal.createOnly'), working: t('proposal.creating'), body: { task: { ...choices, start: false } } }
      }
      beside={
        inChat ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className={DECISION_BUTTON}
            onClick={() => chat().setComposerPrefill(t('proposal.changePrefill'))}
            data-attr="task-proposal-change"
          >
            {t('proposal.change')}
          </Button>
        ) : undefined
      }
      dismissLabel={t('proposal.cancel')}
      quietDismiss
      headline={({ status }) => t(`proposal.${headline[status as keyof typeof headline] ?? 'failed'}`, { name })}
      decidedBody={({ status }) =>
        status === 'dismissed' && (taskHref ?? pageHref) ? (
          <Button asChild size="sm" variant="secondary" className={cn(DECISION_BUTTON, 'mt-2 self-start')} data-attr="task-proposal-back">
            <Link href={taskHref ?? pageHref ?? ''}>{t(taskHref ? 'proposal.openTask' : 'proposal.back')}</Link>
          </Button>
        ) : status === 'applied' && (runHref || taskHref) ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {runHref && (
              <Button asChild size="sm" className={DECISION_BUTTON} data-attr="task-proposal-open-run">
                <Link href={runHref}>{t('proposal.openRun')}</Link>
              </Button>
            )}
            {taskHref && (
              <Button asChild size="sm" variant="secondary" className={DECISION_BUTTON} data-attr="task-proposal-open-task">
                <Link href={taskHref}>{t('proposal.openTask')}</Link>
              </Button>
            )}
          </div>
        ) : null
      }
    />
  )
}
