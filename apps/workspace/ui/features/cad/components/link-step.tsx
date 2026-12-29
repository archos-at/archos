'use client'

import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ArrowRight, ExternalLink, FolderOpen, FolderPlus } from 'lucide-react'
import { listProjects, type ProjectListItem } from '@/adapters/api/projects-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { LoadError } from '@/components/ui/load-error'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { SearchField } from '@/components/ui/search-field'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import { useModelLink } from '../hooks/use-model-link'
import { NO_OFFICE, type CadOffice } from '../lib/office'
import { projectNameFrom, rankProjects } from '../lib/project-match'
import { CopyingAfterLink, SameModelChoice } from './model-sharing'
import { OtherOffices } from './station-action'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'
import { Arrival } from '@/components/motion/height-arrival'

export interface LinkStepProps {
  model: CadModelView
  office?: CadOffice
  onLinked: (projectId: string) => unknown
  onOpenOutside: (path: string) => void
  loadProjects?: () => Promise<ProjectListItem[]>
  className?: string
}

const SEARCH_FROM = 6
const CREATING = 'new'

export function LinkStep({
  model,
  office = NO_OFFICE,
  onLinked,
  onOpenOutside,
  loadProjects = listProjects,
  className,
}: LinkStepProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const { canCreateProjects: canCreate } = office
  const client = useCadClient()
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  const [query, setQuery] = useState('')
  const chosen = useModelLink(model, onLinked)
  const { busy: linking, problem, linkTo } = chosen

  useEffect(() => {
    let left = false
    setFailed(false)
    loadProjects().then(
      (all) => !left && setProjects(all),
      () => !left && setFailed(true)
    )
    return () => {
      left = true
    }
  }, [loadProjects, round])

  useEffect(() => {
    const again = (): void => {
      if (document.visibilityState === 'visible') setRound((now) => now + 1)
    }
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('focus', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [])

  const name = model.projectName || t('connect.untitled')
  const ranked = useMemo(() => {
    const all = projects ?? []
    const now = query === '' ? all.find((project) => project.id === model.linkedProjectId) : undefined
    return now
      ? { likely: now, rest: all.filter((project) => project !== now) }
      : rankProjects(model.projectName, all, query)
  }, [model.projectName, model.linkedProjectId, projects, query])

  const newName = projectNameFrom(model.projectName ?? '') || t('link.newName')
  const created = useRef<string | null>(null)

  const link = (project: ProjectListItem): Promise<void> =>
    linkTo(project.id, () => Promise.resolve(project.id))
  /** A second press after a failed link takes the project the first one made. */
  const createAndLink = (): Promise<void> =>
    linkTo(CREATING, async () => (created.current ??= await client.createProject(newName)))
  const newProject = (
    <BusyButton
      type="button"
      variant={projects?.length === 0 || !ranked.likely ? 'default' : 'secondary'}
      size="sm"
      className="h-auto min-h-8 max-w-full self-start whitespace-normal py-1.5 text-left"
      busy={linking === CREATING}
      blocked={linking !== null && linking !== CREATING}
      busyLabel={t('link.creating')}
      icon={<FolderPlus aria-hidden />}
      onClick={() => void createAndLink()}
      data-attr="cad-project-create"
    >
      {t('link.createNamed', { name: newName })}
    </BusyButton>
  )

  return (
    <div
      className={cn('flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-6 sm:mx-auto sm:w-full sm:max-w-md', className)}
      data-testid="cad-link-step"
      {...MODEL_CONTENT}
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="text-section text-balance [overflow-wrap:anywhere]">{t('link.title', { model: name })}</h2>
      </div>
      {!chosen.question && <CopyingAfterLink model={name} />}
      <Arrival>
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {t(`problems.${problem}`)}
          </p>
        )}
      </Arrival>
      {chosen.question ? (
        <div key="question" className="arrives flex flex-col gap-5">
          <SameModelChoice link={chosen} />
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={chosen.goBack} data-attr="cad-same-model-back">
            {t('sharing.back')}
          </Button>
        </div>
      ) : failed && projects === null ? (
        <LoadError onRetry={() => setRound(round + 1)} />
      ) : projects === null ? (
        <div key="reading" className="flex flex-col gap-1.5" aria-hidden>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : projects.length === 0 ? (
        <div key="no-projects" className="arrives flex flex-col items-start gap-3">
          {canCreate ? (
            newProject
          ) : (
            <>
            <p className="text-sm">{t('link.noneAtAll')}</p>
            <Button
              type="button"
              size="sm"
              onClick={() => onOpenOutside('/app/projects')}
              data-attr="cad-projects-open"
            >
              <ExternalLink aria-hidden />
              {t('link.create')}
            </Button>
            </>
          )}
        </div>
      ) : (
        <div key="projects" className="arrives flex flex-col gap-5">
          {ranked.likely && (
            <section className="flex flex-col gap-1.5">
              <SectionLabel as="h3">{t(model.linkedProjectId ? 'link.current' : 'link.likely')}</SectionLabel>
              <div className="bg-sheet rounded-control -mx-2 shadow-sm">
                <ProjectRow project={ranked.likely} busy={linking} onPress={link} />
              </div>
            </section>
          )}
          {canCreate && !ranked.likely && query === '' && newProject}
          <section className="flex flex-col gap-2">
            <SectionLabel as="h3">{t('link.all')}</SectionLabel>
            {projects.length >= SEARCH_FROM && (
              <SearchField
                value={query}
                onChange={setQuery}
                label={t('link.search')}
                placeholder={t('link.search')}
                clearLabel={t('link.clear')}
              />
            )}
            {ranked.rest.length === 0 && query ? (
              <p className="text-muted-foreground py-3 text-sm" role="status">
                {t('link.none')}
              </p>
            ) : (
              <ul className="-mx-2 flex flex-col">
                {ranked.rest.map((project) => (
                  <li
                    key={project.id}
                    className={cn(ROW_HAIRLINE, '[--row-end:0.5rem] [--row-text:2.125rem]')}
                  >
                    <ProjectRow project={project} busy={linking} onPress={link} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {canCreate && (ranked.likely !== null || query !== '') && newProject}
        </div>
      )}
      {!chosen.question && <OtherOffices office={office} />}
    </div>
  )
}

function ProjectRow({
  project,
  busy,
  onPress,
}: {
  project: ProjectListItem
  busy: string | null
  onPress: (project: ProjectListItem) => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const mine = busy === project.id
  return (
    <button
      type="button"
      data-attr="cad-model-link"
      aria-busy={mine || undefined}
      aria-disabled={busy !== null || undefined}
      onClick={() => void onPress(project)}
      className={cn(
        'group rounded-control hover:bg-hover flex min-h-11 w-full items-center gap-2.5 px-2 py-2 text-left',
        FOCUS_RING_INSET
      )}
    >
      <FolderOpen className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <span className="text-name min-w-0 flex-1 [overflow-wrap:anywhere]">{project.name}</span>
      {mine ? (
        <Spinner size="sm" label={t('link.linking')} className="text-muted-foreground" />
      ) : (
        <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
      )}
    </button>
  )
}
