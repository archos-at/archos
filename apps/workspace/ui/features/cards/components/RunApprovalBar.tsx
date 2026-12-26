'use client'

import { useState, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useAuth } from '@/adapters/auth'
import { reviewRun } from '@/adapters/api/jobs-client'
import { useChatStore } from '@/features/chat/store'
import { documentFilesHref } from '@/features/documents/lib/document-question'
import { folderName } from '@/features/jobs/lib/brief-text'
import { readRunOfChat, useRunOfChat } from '@/features/runs/hooks/use-run-of-chat'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { cn } from '@/lib/utils'
import { DECISION_BUTTON } from './card-chrome'

export type RunWithApproval = RunView & { approval: NonNullable<RunView['approval']> }

/** The run whose result this file is, when a person approves it before it is filed. */
export function useApprovalOfFile(format: string): RunWithApproval | null {
  const run = useRunOfChat()
  return run?.approval?.format === format ? (run as RunWithApproval) : null
}

const DOT = { open: 'bg-warning', filed: 'bg-success', rejected: 'bg-muted-foreground' } as const

export function RunApprovalBar({ run }: { run: RunWithApproval }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { user } = useAuth()
  const projectId = useChatStore((state) => state.projectId)
  const [filing, setFiling] = useState(false)
  const [failed, setFailed] = useState(false)
  const { state, approverUserId, approverName } = run.approval
  const folder = folderName(t, run.approval.folder)
  const mine = user?.id === approverUserId
  const filedId = run.report?.filedDocumentId ?? null

  const approve = async (): Promise<void> => {
    if (!projectId || filing) return
    setFiling(true)
    setFailed(false)
    try {
      await reviewRun(projectId, run.runId, 'accepted')
    } catch {
      setFailed(true)
    }
    await readRunOfChat(projectId, run.runId)
    setFiling(false)
  }

  return (
    <div className="border-border flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3" data-testid="run-approval" data-state={state}>
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-2" role="status">
        <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[state])} />
        <div className="min-w-0 text-sm">
          <p className="break-words">{t(`approval.${state}`, { folder })}</p>
          {state === 'open' && (
            <p className="text-muted-foreground card-caption break-words">
              {mine ? t('approval.then', { folder }) : t('approval.byOther', { name: approverName ?? t('approval.someone'), folder })}
            </p>
          )}
        </div>
      </div>
      {state === 'open' && mine && (
        <Button
          size="sm"
          className={DECISION_BUTTON}
          aria-disabled={filing || undefined}
          aria-busy={filing || undefined}
          onClick={() => void approve()}
          data-testid="run-approve"
          data-attr="run-approve"
        >
          <StackedLabel busy={filing} idle={t('approval.approve')} working={t('approval.approving')} />
        </Button>
      )}
      {state === 'filed' && filedId && projectId && (
        <Button asChild variant="secondary" size="sm" className={DECISION_BUTTON} data-testid="run-approval-open" data-attr="run-approval-open">
          <a href={documentFilesHref(projectId, filedId)}>{t('approval.openFile')}</a>
        </Button>
      )}
      <Arrival className="basis-full">
        {failed && (
          <p className="card-caption text-destructive" role="alert">
            {t('approval.failed')}
          </p>
        )}
      </Arrival>
    </div>
  )
}
