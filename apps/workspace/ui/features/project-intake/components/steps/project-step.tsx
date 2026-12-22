'use client'

import { useState, type JSX } from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { intakeProjectStepCopy } from '@/i18n/namespaces/intake-project-step'
import { createParticipantsClient, type ParticipantsClient } from '@/lib/projects/participants-client'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import { PRIMARY_ACTION_CLASS, StepFooter, StepHeading } from '../setup-frame'
import { DialogFactsSection } from '../project/dialog-facts-section'
import { ParticipantsSection } from '../project/participants-section'
import { participantRows } from '../project/participants'
import { useParticipants } from '../project/use-participants'
import type { SetupStepProps } from './types'

export interface ProjectStepProps extends SetupStepProps {
  client?: ParticipantsClient
  siteClient?: SiteResolutionClient
}

export function ProjectStep({ view, projectId, busy, canDecide, onDecide, onRefresh, onNext, client: given, siteClient }: ProjectStepProps): JSX.Element {
  const t = useTranslations(intakeProjectStepCopy)
  const [client] = useState(() => given ?? createParticipantsClient())
  const participants = useParticipants(projectId, client)
  const current = participantRows(participants.peopleRecord?.people ?? [], participants.roster).filter((row) => row.person.kind !== 'former')
  const people = current.length
  const alone = people === 1 && current[0].you

  return (
    <div className="mx-auto w-full max-w-[1040px]" data-testid="setup-step-project">
      <StepHeading title={t('title')}>{t('intro')}</StepHeading>
      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:mt-8 lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]">
        <DialogFactsSection
          view={view}
          projectId={projectId}
          project={participants.project}
          peopleRecord={participants.peopleRecord}
          canDecide={canDecide}
          busy={busy}
          onDecide={onDecide}
          onRecordChanged={() => void participants.reload()}
          onRefresh={onRefresh}
          siteClient={siteClient}
        />
        <ParticipantsSection
          projectId={projectId}
          client={client}
          peopleRecord={participants.peopleRecord}
          roster={participants.roster}
          loading={participants.loading}
          reload={participants.reload}
        />
      </div>
      {onNext && (
        <StepFooter
          attention={alone}
          note={people > 0 ? (alone ? t('people.noteAlone') : t('people.note', { count: people })) : undefined}
          primary={
            <Button type="button" onClick={onNext} className={PRIMARY_ACTION_CLASS} data-attr="intake-next">
              {t('next')}
              <ArrowRight aria-hidden />
            </Button>
          }
        />
      )}
    </div>
  )
}
