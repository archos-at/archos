'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { listTaskTemplates } from '@/adapters/api/jobs-client'
import { FilterChip } from '@/components/ui/filter-chip'
import {
  TEMPLATE_CATEGORIES,
  type TaskTemplateView,
  type TemplateCategory,
} from '@/lib/task-templates/wire'
import { AutomationPlaces, automationHrefs } from '@/features/tasks'
import { skillDisplayName } from '@/lib/skills/display-name'
import { OfficeTemplateMenu } from './office-template-menu'

interface RecommendedPanelProps {
  projectId: string
  canManageJobs: boolean
  basePath?: string
  pathname?: string
}

type CategoryFilter = TemplateCategory | 'all'

const TEMPLATE_GRID = 'grid gap-4 @2xl/templates:grid-cols-2 @6xl/templates:grid-cols-3'

export function RecommendedPanel({ projectId, canManageJobs, basePath, pathname }: RecommendedPanelProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [templates, setTemplates] = useState<TaskTemplateView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<CategoryFilter>('all')
  const hrefs = automationHrefs(projectId, basePath)

  const load = useCallback(() => {
    setFailed(false)
    setTemplates(null)
    listTaskTemplates(projectId)
      .then(setTemplates)
      .catch(() => setFailed(true))
  }, [projectId])

  useEffect(load, [load])

  const replace = useCallback((changed: TaskTemplateView) => {
    setTemplates((current) => current?.map((template) => (template.id === changed.id ? changed : template)) ?? null)
  }, [])
  const drop = useCallback((templateId: string) => {
    setTemplates((current) => current?.filter((template) => template.id !== templateId) ?? null)
  }, [])

  const shown = useMemo(
    () => (templates ?? []).filter((template) => filter === 'all' || template.category === filter),
    [templates, filter],
  )
  const present = useMemo(
    () => TEMPLATE_CATEGORIES.filter((category) => templates?.some((template) => template.category === category)),
    [templates],
  )
  const builtin = shown.filter((template) => template.source === 'builtin')
  const office = shown.filter((template) => template.source === 'office')
  const contentRef = useRef<HTMLDivElement>(null)
  const filterRef = useRef<HTMLDivElement>(null)
  const stateKey = failed ? 'failed' : templates === null ? 'loading' : 'ready'
  const swapKey = `${stateKey}:${filter}:${shown.length}`
  useSwapFade(contentRef, swapKey)
  useHeightGlide(contentRef, swapKey)
  const filterKey = `${stateKey}:${present.join('|')}`
  useSwapFade(filterRef, filterKey)
  useHeightGlide(filterRef, filterKey)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="recommended-panel">
      <AutomationPlaces projectId={projectId} basePath={basePath} pathname={pathname} />
      <div className="listing-container @container/templates flex flex-col gap-8 px-4 pb-8 pt-6 md:px-8">
        <div ref={filterRef} className="-mx-4 flex gap-2 overflow-x-auto px-4 *:shrink-0 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label={t('recommended.filterLabel')}>
          <FilterChip
            label={t('recommended.all')}
            active={filter === 'all'}
            onClick={() => setFilter('all')}
            data-testid="recommended-category-all"
          />
          {present.map((category) => (
            <FilterChip
              key={category}
              label={t(`recommended.category.${category}`)}
              data-testid="recommended-category-filter"
              active={filter === category}
              onClick={() => setFilter(filter === category ? 'all' : category)}
            />
          ))}
        </div>

        <div ref={contentRef} className="flex flex-col gap-8">
          {failed ? (
            <LoadError title={t('recommended.loadError')} onRetry={load} />
          ) : templates === null ? (
            <TemplateCardsSkeleton />
          ) : (
            <>
              <TemplateSection
                heading={t('recommended.builtinHeading')}
                hint={t('recommended.builtinHint')}
                testId="recommended-builtin"
              >
                {builtin.length === 0 ? (
                  <p className="text-meta text-muted-foreground">{t('recommended.empty')}</p>
                ) : (
                  builtin.map((template) => (
                    <TemplateCard
                      key={template.id}
                      template={template}
                      href={canManageJobs ? hrefs.setUp(template.id) : null}
                    />
                  ))
                )}
              </TemplateSection>

              <TemplateSection
                heading={t('recommended.officeHeading')}
                hint={t('recommended.officeHint')}
                testId="recommended-office"
              >
                {office.map((template) => (
                  <TemplateCard
                    key={template.id}
                    template={template}
                    href={canManageJobs ? hrefs.setUp(template.id) : null}
                    manage={
                      template.canEdit ? (
                        <OfficeTemplateMenu
                          projectId={projectId}
                          template={template}
                          onChanged={replace}
                          onDeleted={drop}
                        />
                      ) : null
                    }
                  />
                ))}
                {filter === 'all' && (
                  <div className="text-muted-foreground flex min-h-21 items-center justify-center rounded-lg border border-dashed border-edge p-4 text-center text-sm">
                    {t('recommended.officeEmpty')}
                  </div>
                )}
              </TemplateSection>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function TemplateSection({
  heading,
  hint,
  testId,
  children,
}: {
  heading: string
  hint: string
  testId: string
  children: React.ReactNode
}): JSX.Element {
  return (
    <section className="flex flex-col gap-3" aria-label={heading} data-testid={testId}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-section">{heading}</h2>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </div>
      <div className={TEMPLATE_GRID}>{children}</div>
    </section>
  )
}

function TemplateCard({
  template,
  href,
  manage = null,
}: {
  template: TaskTemplateView
  href: string | null
  manage?: React.ReactNode
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const skill = template.skillName ? t('recommended.skill', { name: skillDisplayName(template.skillName) }) : t('recommended.noSkill')
  const basis =
    template.grounding.guideline === 'required'
      ? t('recommended.needsGuideline')
      : template.grounding.minDocuments > 0
        ? t('recommended.needsDocuments', { count: template.grounding.minDocuments })
        : t(`recommended.cadence.${template.cadence}`)
  const usage = template.usedBy > 0 ? t('recommended.usedBy', { count: template.usedBy }) : t('recommended.unused')
  const meta = template.source === 'office' && template.createdByName
    ? `${skill} · ${t('recommended.savedBy', { name: template.createdByName })} · ${usage}`
    : `${skill} · ${basis}`

  return (
    <article
      className="bg-sheet flex min-w-0 flex-col gap-2.5 rounded-lg p-4 shadow-sm"
      data-testid="template-card"
      data-template-id={template.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-name min-w-0 break-words text-pretty">{template.name}</h3>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <span className="text-meta text-muted-foreground">{t(`recommended.category.${template.category}`)}</span>
          {manage}
        </span>
      </div>
      {template.description && (
        <p className="text-muted-foreground text-sm leading-snug">{template.description}</p>
      )}
      <div className="mt-auto flex items-center justify-between gap-3">
        <span className="text-meta text-muted-foreground min-w-0">{meta}</span>
        {href && (
          <Button asChild size="sm" variant="secondary" className="shrink-0" data-testid="template-set-up">
            <Link href={href}>
              {t('recommended.setUp')}
            </Link>
          </Button>
        )}
      </div>
    </article>
  )
}

function TemplateCardsSkeleton(): JSX.Element {
  return (
    <div className={TEMPLATE_GRID} aria-hidden="true">
      {[0, 1, 2].map((key) => (
        <div key={key} className="bg-sheet rounded-lg p-4 shadow-sm">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="mt-3 h-3.5 w-4/5" />
          <Skeleton className="mt-6 h-3.5 w-3/5" />
        </div>
      ))}
    </div>
  )
}
