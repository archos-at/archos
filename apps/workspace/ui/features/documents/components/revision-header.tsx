'use client'

import type { JSX, ReactNode } from 'react'
import { useCopyStanding } from '@/features/cad'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { StageTrack } from '@/components/ui/stage-track'
import type { ModelCopy } from '@/lib/documents/model-copy'
import { CLAUSE_JOIN } from '@/lib/format'
import { LIFECYCLE_STAGES, decidedOf, type DocumentVersionBadgeSubject } from '../lib/document-lifecycle'
import { answerText, nextStepText } from '../lib/revision-rail-copy'
import type { RevisionStanding, resolvePerson } from '../lib/revision-standing'
import { DocumentVersionStateBadge } from './document-version-badge'

const STAGE_LABEL_KEYS = [
  'lifecycle.states.draft',
  'lifecycle.states.inReview',
  'lifecycle.states.published',
] as const

function badgeSubject(standing: RevisionStanding, modelCopy: ModelCopy | null): DocumentVersionBadgeSubject | null {
  const { state } = standing
  if (state === null) return null
  const lifecycle = state === 'archived' ? 'archived' : 'active'
  if (modelCopy) return { modelCopy, decided: state === 'archived' ? null : decidedOf(state), lifecycle }
  return { modelCopy: null, versionState: state === 'archived' ? null : state, lifecycle }
}

/** Where the file's newest version stands. A model's copy says its standing instead: no step of approval, and which version answers read. */
export function RevisionHeader({
  standing,
  modelCopy,
  person,
  headerAct,
  action,
}: {
  standing: RevisionStanding
  /** Required, so that a model's copy cannot be told in the words of approval by leaving it out. */
  modelCopy: ModelCopy | null
  person: (userId: string | null) => ReturnType<typeof resolvePerson>
  headerAct: string | null
  /** The one thing to do with it, in reach while the section is shut. */
  action?: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const copyWords = useCopyStanding()
  const stageLabels = STAGE_LABEL_KEYS.map((key) => t(key))
  const subject = badgeSubject(standing, modelCopy)
  const { progress, stage } = modelCopy ? { progress: null, stage: null } : standing
  const copy = modelCopy ? { ...copyWords(modelCopy.standing), kind: modelCopy.standing.answers.kind } : null
  return (
    <div className="space-y-1.5" data-testid="revision-header">
      <p className="text-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug">
        {standing.number !== null && (
          <span className="font-medium" data-testid="revision-header-label">
            {t('preview.revision.rail.number', { number: standing.number })}
          </span>
        )}
        {subject && <DocumentVersionStateBadge subject={subject} always className="bg-background" testId="document-lifecycle-state" />}
        {action && <span className="-my-0.5 ml-auto">{action}</span>}
      </p>
      {copy && (
        <p className="text-foreground text-xs leading-snug" data-testid="revision-model-copy">
          {[copy.version, copy.stopped].filter(Boolean).join(CLAUSE_JOIN)}
        </p>
      )}
      {progress && stage !== null && (
        <div data-testid="document-lifecycle-position">
          <StageTrack
            stages={LIFECYCLE_STAGES}
            reached={progress.reached}
            halted={progress.halted}
            tone={progress.tone}
            labels={stageLabels}
            current={stage}
            data-testid="document-lifecycle-track"
          />
          <span className="sr-only">
            {t('preview.revision.rail.stepOf', { step: stage + 1, total: LIFECYCLE_STAGES.length, stage: stageLabels[stage] })}
          </span>
        </div>
      )}
      {!modelCopy && standing.nextStep && (
        <p className="text-foreground text-xs leading-snug" data-testid="revision-next-step" data-step={standing.nextStep.kind}>
          {nextStepText(standing.nextStep, person, t, locale)}
        </p>
      )}
      {copy ? (
        copy.answers && (
          <p className="text-muted-foreground text-xs leading-snug" data-testid="revision-answer" data-answer={copy.kind}>
            {copy.answers}
          </p>
        )
      ) : (
        <p className="text-muted-foreground text-xs leading-snug" data-testid="revision-answer" data-answer={standing.answer.kind}>
          {answerText(standing, t)}
        </p>
      )}
      {headerAct && (
        <p className="text-muted-foreground text-xs leading-snug" data-testid="revision-header-act">
          {headerAct}
        </p>
      )}
    </div>
  )
}
