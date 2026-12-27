'use client'

import { useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { SettingsRow } from '@/components/settings/settings-rows'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { ProjectRecordView } from '@/lib/projects/project-record-types'
import { NameGlance } from './overview/name-glance'
import { ProjectRecordPeople, ProjectRecordPeriod, useProjectPeriodText } from './project-record-editor'

export interface ProjectRecordRowsProps {
  projectId: string
  projectRecord: ProjectRecordView
  /** Where the address is entered, for whoever may. */
  addressHref?: string
}

export function ProjectRecordRows({ projectId, projectRecord, addressHref }: ProjectRecordRowsProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const period = useProjectPeriodText(projectRecord)
  const { people, canEdit, canErase } = projectRecord
  const openRecord = canEdit || canErase || people.length > 0 ? () => setOpen(true) : undefined

  return (
    <>
      <SettingsRow
        label={t('projectRecord.address')}
        value={projectRecord.address ?? t('projectRecord.addressMissing')}
        href={addressHref}
        data-testid="project-record-address"
      />
      <SettingsRow
        label={t('projectRecord.period')}
        value={period}
        onClick={openRecord}
        data-attr="project-record-period-open"
        data-testid="project-record-period"
      />
      <SettingsRow
        label={t('projectRecord.people')}
        value={people.length === 0 ? t('projectRecord.noPeople') : <NameGlance names={people.map((person) => person.name)} />}
        onClick={openRecord}
        data-attr="project-record-people-open"
        data-testid="project-record-people"
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent fullScreenOnMobile className="sm:max-w-2xl" data-testid="project-record-dialog">
          <DialogHeader>
            <DialogTitle>{t('projectRecord.heading')}</DialogTitle>
            <DialogDescription>{t('projectRecord.dialogDescription')}</DialogDescription>
          </DialogHeader>
          <section className="space-y-3" aria-labelledby="project-record-period-heading">
            <SectionLabel as="h3" id="project-record-period-heading">
              {t('projectRecord.period')}
            </SectionLabel>
            <ProjectRecordPeriod projectId={projectId} projectRecord={projectRecord} onChanged={() => router.refresh()} />
          </section>
          <section className="space-y-3" aria-labelledby="project-record-people-heading">
            <SectionLabel as="h3" id="project-record-people-heading">
              {t('projectRecord.people')}
            </SectionLabel>
            <ProjectRecordPeople projectId={projectId} projectRecord={projectRecord} onChanged={() => router.refresh()} />
          </section>
          <DialogFooter className="items-center sm:justify-between">
            <p className="text-muted-foreground text-xs">{t('projectRecord.privacy')}</p>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('projectRecord.done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
