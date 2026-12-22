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
import { problemOf, type CadProblem } from '../lib/client'
import { projectNameFrom, rankProjects } from '../lib/project-match'

export interface LinkStepProps {
  model: CadModelView
  canCreate?: boolean
  onLinked: (projectId: string) => unknown
  onOpenOutside: (path: string) => void
  loadProjects?: () => Promise<ProjectListItem[]>
}

const SEARCH_FROM = 6
const CREATING = 'new'

export function LinkStep({
  model,
  canCreate = false,
  onLinked,
  onOpenOutside,
  loadProjects = listProjects,
}: LinkStepProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  const [query, setQuery] = useState('')
  const [linking, setLinking] = useState<string | null>(null)
  const [problem, setProblem] = useState<CadProblem | null>(null)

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

  const linkTo = async (mark: string, findProject: () => Promise<string>): Promise<void> => {
    if (linking) return
    setLinking(mark)
    setProblem(null)
    try {
      const projectId = await findProject()
      await client.link(projectId, model.projectKey)
      await onLinked(projectId)
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setLinking(null)
    }
  }
  const link = (project: ProjectListItem): Promise<void> =>
    linkTo(project.id, () => Promise.resolve(project.id))
  /** A second press after a failed link takes the project the first one made. */
  const createAndLink = (): Promise<void> =>
    linkTo(CREATING, async () => (created.current ??= await client.createProject(newName)))
  const newProject = (
    <BusyButton
      type="button"
      variant={projects?.length === 0 ? 'default' : 'secondary'}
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
      className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-6 sm:mx-auto sm:w-full sm:max-w-md"
      data-testid="cad-link-step"
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="text-section text-balance">{t('link.title')}</h2>
        <p className="text-muted-foreground text-sm text-pretty [overflow-wrap:anywhere]">
          {t('link.body', { model: name })}
        </p>
      </div>
      {problem && (
        <p role="alert" className="text-destructive text-sm">
          {t(`problems.${problem}`)}
        </p>
      )}
      {failed && projects === null ? (
        <LoadError onRetry={() => setRound(round + 1)} />
      ) : projects === null ? (
        <div className="flex flex-col gap-1.5" aria-hidden>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm">{t('link.noneAtAll')}</p>
          {canCreate ? (
            newProject
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => onOpenOutside('/app/projects')}
              data-attr="cad-projects-open"
            >
              <ExternalLink aria-hidden />
              {t('link.create')}
            </Button>
          )}
        </div>
      ) : (
        <>
          {ranked.likely && (
            <section className="flex flex-col gap-1.5">
              <SectionLabel as="h3">{t(model.linkedProjectId ? 'link.current' : 'link.likely')}</SectionLabel>
              <div className="bg-sheet rounded-control -mx-2 shadow-sm">
                <ProjectRow project={ranked.likely} busy={linking} onPress={link} />
              </div>
            </section>
          )}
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
          {canCreate && (
            <section className="flex flex-col gap-2">
              <SectionLabel as="h3">{t('link.notThere')}</SectionLabel>
              {newProject}
            </section>
          )}
        </>
      )}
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
