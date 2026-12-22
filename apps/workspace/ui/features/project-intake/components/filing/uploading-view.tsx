'use client'

import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { Check, Clock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileFigure, FileKind, NoNeedToWait } from '@/components/ui/file-figure'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import { useTransferRate } from '@/features/documents/hooks/use-transfer-rate'
import { summarizeTransfer, uploadPercent, uploadPhase } from '@/features/documents/lib/upload-progress'
import { trayDetail } from '@/features/documents/lib/upload-tray-wording'
import { mayRetryUpload, type TrackedFile } from '@/features/documents/types'
import { useOnline } from '@/hooks/use-online'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { formatBytes } from '@/lib/format'
import { arrivedUploads, uploadGroups } from '../../lib/upload-groups'
import { FilingCard } from './filing-atoms'

export interface FilingUploads {
  files: readonly TrackedFile[]
  onRetry: (id: string) => void
  onCancelAll: () => void
}

const SHOWN_ROWS = 8
const SHOWN_NEXT = 2
const GROUPED_FROM = 20

export function UploadingView({ files, onRetry, onCancelAll }: FilingUploads): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const tFiles = useTranslations(filesCopy)
  const { locale } = useLocale()
  const online = useOnline()
  const [all, setAll] = useState(false)
  const summary = useMemo(() => summarizeTransfer(files), [files])
  const groups = useMemo(() => uploadGroups(files), [files])
  const moving = summary.stage === 'transferring'
  const rate = useTransferRate(summary.uploadedBytes, summary.remainingBytes, moving)
  const { arrived, total } = arrivedUploads(files)
  const number = (value: number): string => value.toLocaleString(locale)
  const detail = !moving
    ? null
    : online
      ? trayDetail({ ...summary, queued: 0 }, { ...rate, processingElapsed: 0, locale, t: tFiles })
      : tFiles('uploads.detail.offline')

  const grouped = groups.failed.length > 0 || total > GROUPED_FROM
  const recent = groups.arrived.slice(-SHOWN_NEXT)
  const next = groups.waiting.slice(0, grouped ? SHOWN_NEXT : Math.max(SHOWN_NEXT, SHOWN_ROWS - recent.length - groups.running.length))
  const waitingMore = groups.waiting.length - next.length
  const retryable = groups.failed.filter(mayRetryUpload)
  const row = (file: TrackedFile): JSX.Element => <UploadLine key={file.id} file={file} onRetry={onRetry} />

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,304px)_minmax(0,1fr)] lg:gap-6">
      <div className="space-y-6">
        <div>
          <FileFigure
            heading={t('uploading.arrivedHeading')}
            value={number(arrived)}
            of={t('uploading.of', { total: number(total) })}
            label={t('uploading.figure', { arrived, total })}
            parts={[
              { key: 'arrived', count: arrived, label: t('uploading.parts.arrived'), state: 'full' },
              { key: 'running', count: groups.running.length, label: t('uploading.parts.running'), state: 'part' },
              { key: 'failed', count: groups.failed.length, label: t('uploading.parts.failed'), state: 'missing' },
              { key: 'waiting', count: groups.waiting.length, label: t('uploading.parts.waiting'), state: 'empty' },
            ]}
          />
          {detail && <p className="text-muted-foreground mt-4 text-sm tabular-nums">{detail}</p>}
          {moving && (
            <Button type="button" variant="inline" className="text-muted-foreground touch-target mt-3 text-[15px]" onClick={onCancelAll} data-attr="uploads-cancel-all">
              {tFiles('uploads.actions.cancelAll')}
            </Button>
          )}
        </div>
        <NoNeedToWait title={t('uploading.noWaitTitle')}>{t('uploading.noWait')}</NoNeedToWait>
      </div>

      <FilingCard aria-label={t('uploading.list')} data-testid="filing-upload-list" className="overflow-hidden">
        {all ? (
          <ul className="max-h-[60dvh] overflow-y-auto overscroll-contain">{files.map(row)}</ul>
        ) : grouped ? (
          <>
            <Group
              title={t('uploading.groups.failed')}
              count={groups.failed.length}
              action={
                retryable.length > 1 && (
                  <Button type="button" variant="inline" className="text-sm" onClick={() => retryable.forEach((file) => onRetry(file.id))} data-attr="uploads-retry-all">
                    {t('uploading.retryAll', { count: retryable.length })}
                  </Button>
                )
              }
            >
              {groups.failed.slice(0, SHOWN_ROWS).map(row)}
            </Group>
            <Group title={t('uploading.groups.running')} count={groups.running.length}>
              {groups.running.map(row)}
            </Group>
            <Group title={t('uploading.groups.next')} count={next.length}>
              {next.map(row)}
            </Group>
          </>
        ) : (
          <ul>{[...recent, ...groups.running, ...next].map(row)}</ul>
        )}
        {(all || grouped || waitingMore > 0) && (
          <div className="border-border/60 text-muted-foreground flex min-h-12 items-center justify-between gap-3 border-t px-[18px] text-sm">
            <span>
              {[grouped && t('uploading.arrivedCount', { count: number(arrived) }), waitingMore > 0 && t('uploading.moreWaiting', { count: waitingMore, shown: number(waitingMore) })]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {(all || grouped) && (
              <Button type="button" variant="inline" className="text-muted-foreground shrink-0" data-attr="intake-upload-list" onClick={() => setAll((shown) => !shown)}>
                {all ? t('uploading.showLess') : t('uploading.showAll', { count: number(files.length) })}
              </Button>
            )}
          </div>
        )}
      </FilingCard>
    </div>
  )
}

function Group({ title, count, action, children }: { title: string; count: number; action?: ReactNode; children: ReactNode }): JSX.Element | null {
  const { locale } = useLocale()
  if (count === 0) return null
  return (
    <section className="border-border/60 border-t first:border-t-0">
      <div className="flex min-h-10 items-center gap-2.5 px-[18px]">
        <SectionLabel as="h3">{title}</SectionLabel>
        <span className="text-muted-foreground text-[13px] tabular-nums">{count.toLocaleString(locale)}</span>
        <span className="ml-auto">{action}</span>
      </div>
      <ul className="border-border/60 border-t">{children}</ul>
    </section>
  )
}

function UploadLine({ file, onRetry }: { file: TrackedFile; onRetry: (id: string) => void }): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const tFiles = useTranslations(filesCopy)
  const { locale } = useLocale()
  const phase = uploadPhase(file)
  const percent = uploadPercent(file) ?? 0
  const failed = phase === 'failed'
  const reason = file.errorMessage ?? tFiles('uploads.row.failed')
  return (
    <li
      className="border-border/60 flex min-h-11 items-center gap-2.5 border-t px-[18px] text-sm first:border-t-0 [contain-intrinsic-size:auto_44px] [content-visibility:auto]"
      data-testid="filing-upload-row"
      data-phase={phase}
    >
      <FileKind name={file.fileName} />
      <span className="flex min-w-0 flex-1 text-[15px]">
        <MiddleTruncate text={file.fileName} />
      </span>
      {failed ? (
        <>
          <span className="text-warning max-w-[40%] shrink-0 truncate" title={reason}>
            {reason}
          </span>
          {mayRetryUpload(file) && (
            <Button type="button" variant="secondary" size="sm" className="px-2.5" onClick={() => onRetry(file.id)} data-attr="uploads-row-retry">
              <RefreshCw className="size-3.5" aria-hidden />
              {t('uploading.retry')}
            </Button>
          )}
        </>
      ) : (
        <>
          <span className="text-muted-foreground shrink-0 tabular-nums max-sm:hidden">{formatBytes(file.fileSize, locale)}</span>
          <span className="flex w-28 shrink-0 items-center justify-end gap-2 tabular-nums">
            {phase === 'uploading' ? (
              <>
                <Progress value={percent} aria-label={t('uploading.rowProgress', { name: file.fileName })} tone="solid" className="h-1 w-11 rounded-full" />
                <span className="w-11 text-right">{percent} %</span>
              </>
            ) : phase === 'queued' ? (
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Clock className="size-3.5" aria-hidden />
                {t('uploading.waits')}
              </span>
            ) : phase === 'canceled' ? (
              <span className="text-muted-foreground">{tFiles('uploads.row.canceled')}</span>
            ) : phase === 'held' ? (
              <span className="text-warning">{tFiles('uploads.row.held')}</span>
            ) : (
              <span className="text-success flex items-center gap-1.5">
                <Check className="size-3.5" aria-hidden />
                {t('uploading.arrived')}
              </span>
            )}
          </span>
        </>
      )}
    </li>
  )
}
