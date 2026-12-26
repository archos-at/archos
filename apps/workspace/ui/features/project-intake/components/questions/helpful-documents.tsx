'use client'

import { useRef, useState, type JSX, type ReactNode } from 'react'
import { ArrowRight, Check, FileText, FolderUp } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Item, ItemList } from '@/components/ui/item'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { withZipAccepted } from '@/features/documents/lib/zip-types'
import { withProjectFormatsAccepted } from '@/features/documents/validation'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import type { DocumentRequest, IntakeDecision } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { useAppConfig } from '@/shared/context'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'

type Answer = 'handedIn' | 'notThere'

/** The first sentence says why; the rest of the register's reason is for whoever looks it up. */
export function shortReason(reason: string): string {
  return /^.*?\p{L}{3,}[.;](?=\s|$)/u.exec(reason)?.[0].replace(/;$/u, '.') ?? reason
}

export function HelpfulDocuments({
  requests: open,
  place,
  note,
  canDecide,
  busy,
  onDecide,
  onFiles,
  onNext,
  onBack,
}: {
  requests: readonly DocumentRequest[]
  place: string | null
  note?: ReactNode
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onFiles?: (files: File[], info?: DropInfo) => void
  onNext?: () => void
  onBack?: () => void
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  // An answered request leaves the view; its row stays, and no further one moves up behind it.
  const [requests] = useState(open)
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(() => new Map())
  const [saving, setSaving] = useState<string | null>(null)
  const settle = (determinant: string, answer: Answer): void => {
    setAnswers((previous) => new Map(previous).set(determinant, answer))
  }
  const missing = async (request: DocumentRequest): Promise<void> => {
    const keys = request.needs.filter((need) => !need.decisive && need.state === 'open').map((need) => need.key)
    setSaving(request.determinant)
    try {
      if (keys.length > 0 && !(await onDecide(keys.map((key) => ({ key, action: 'unknown' }))))) return
      settle(request.determinant, 'notThere')
    } finally {
      setSaving(null)
    }
  }
  const { isDragging, dragHandlers } = useFileDragDrop({
    onDrop: (files, info) => onFiles?.(files, info),
    disabled: !onFiles || !canDecide,
    acceptZip: true,
    projectFolder: true,
  })
  return (
    <div className="w-full min-w-0" data-testid="helpful-documents">
      <h1 className={cn(PAGE_TITLE_CLASS, 'lg:pr-10')}>{t('help.title', { count: requests.length })}</h1>
      <p className="text-muted-foreground mt-1.5 text-sm">{place ? t('help.lead', { place }) : t('help.leadUnplaced')}</p>
      {note && <div className="text-muted-foreground mt-2 text-[13px] leading-snug">{note}</div>}
      <ItemList className="border-border bg-card divide-border/70 mt-7 rounded-[12px]" aria-label={t('groups.voluntary')}>
        {requests.map((request) => (
          <DocumentRow
            key={request.determinant}
            request={request}
            answer={answers.get(request.determinant)}
            disabled={!canDecide}
            busy={saving === request.determinant}
            blocked={busy}
            onPick={
              onFiles &&
              ((files) => {
                onFiles(files)
                settle(request.determinant, 'handedIn')
              })
            }
            onMissing={() => void missing(request)}
          />
        ))}
      </ItemList>
      {onFiles && (
        <div
          {...dragHandlers}
          data-testid="helpful-documents-drop"
          data-dragging={isDragging || undefined}
          className={cn(
            'border-border mt-5 hidden items-center justify-center gap-3 rounded-[12px] border border-dashed px-5 py-9 text-[15px] md:flex',
            'transition-colors duration-quick ease-out motion-reduce:transition-none',
            isDragging && 'border-primary bg-primary/5'
          )}
        >
          <FolderUp className="size-5 shrink-0" aria-hidden />
          <p className="text-muted-foreground text-pretty">
            <span className="text-foreground font-medium">{t('help.together')}</span> {t('help.recognised')}
          </p>
        </div>
      )}
      <StepFooter
        note={t('help.later')}
        primary={
          onNext && (
            <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={onNext} data-attr="intake-next">
              {t('next')}
              <ArrowRight aria-hidden />
            </Button>
          )
        }
        aside={
          onBack && (
            <button type="button" className={ASIDE_ACTION_CLASS} onClick={onBack} data-attr="intake-back-to-questions">
              {t('help.back')}
            </button>
          )
        }
      />
    </div>
  )
}

function DocumentRow({
  request,
  answer,
  disabled,
  busy,
  blocked,
  onPick,
  onMissing,
}: {
  request: DocumentRequest
  answer?: Answer
  disabled: boolean
  busy: boolean
  blocked: boolean
  onPick?: (files: File[]) => void
  onMissing: () => void
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const input = useRef<HTMLInputElement>(null)
  const accepted = withProjectFormatsAccepted(withZipAccepted(useAppConfig().fileUpload.acceptedTypes))
  return (
    <Item
      className="flex-col items-stretch gap-3 px-5 py-4 hover:bg-transparent md:flex-row md:items-center md:gap-5 md:px-6"
      data-testid={`document-request-${request.determinant}`}
      data-answer={answer}
    >
      <div className="flex min-w-0 flex-1 gap-4">
        <FileText className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-[15px] font-medium hyphens-auto">{request.document}</p>
          <p className="text-muted-foreground mt-0.5 text-pretty text-sm hyphens-auto">{shortReason(request.reason)}</p>
        </div>
      </div>
      {answer ? (
        <p role="status" className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-sm">
          {answer === 'handedIn' && <Check className="text-success size-4" aria-hidden />}
          {t(answer === 'handedIn' ? 'value.handedIn' : 'help.notThere')}
        </p>
      ) : (
        <div className="flex shrink-0 items-center gap-4">
          {onPick && (
            <>
              <input
                ref={input}
                type="file"
                multiple
                accept={accepted}
                className="hidden"
                disabled={disabled}
                data-testid="document-request-input"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  if (files.length > 0) onPick(files)
                }}
              />
              <Button
                type="button"
                variant="secondary"
                className="max-md:h-11"
                disabled={disabled}
                aria-label={t('handIn.pickAria', { label: request.document })}
                onClick={() => input.current?.click()}
                data-attr="intake-pick"
              >
                {t('handIn.pick')}
              </Button>
            </>
          )}
          <BusyButton
            type="button"
            variant="inline"
            className="text-muted-foreground touch-target text-sm font-normal"
            disabled={disabled}
            busy={busy}
            blocked={blocked}
            busyLabel={t('card.unknownBusy')}
            aria-label={t('help.notHaveAria', { label: request.document })}
            onClick={onMissing}
            data-attr="intake-document-missing"
          >
            {t('help.notHave')}
          </BusyButton>
        </div>
      )}
    </Item>
  )
}
