'use client'

import type { JSX } from 'react'
import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useHeightGlide } from '@/components/motion/height-glide'
import { MovingRows } from '@/components/motion/moving-rows'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { FilterChip } from '@/components/ui/filter-chip'
import { TEMPLATE_CATEGORIES, type TaskTemplateView, type TemplateCategory } from '@/lib/task-templates/wire'
import { skillDisplayName } from '@/lib/skills/display-name'
import { OfficeTemplateMenu } from './office-template-menu'

interface TemplateCardsProps {
  projectId: string
  templates: readonly TaskTemplateView[] | null
  failed: boolean
  setUpHref: (templateId: string) => string | null
  onSetUp: (templateId: string) => void
  onRetry: () => void
  onChanged: (template: TaskTemplateView) => void
  onDeleted: (templateId: string) => void
}

type CategoryFilter = TemplateCategory | 'all'

const TEMPLATE_GRID = 'grid gap-4 @2xl/templates:grid-cols-2 @6xl/templates:grid-cols-3'

export function TemplateCards({
  projectId,
  templates,
  failed,
  setUpHref,
  onSetUp,
  onRetry,
  onChanged,
  onDeleted,
}: TemplateCardsProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [filter, setFilter] = useState<CategoryFilter>('all')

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
  const stateKey = failed ? 'failed' : templates === null ? 'loading' : 'ready'
  useSwapFade(contentRef, `${stateKey}:${filter}`)
  useHeightGlide(contentRef, `${stateKey}:${filter}:${shown.length}`)

  return (
    <div className="listing-container @container/templates flex flex-col gap-8 px-4 pb-8 pt-6 md:px-8">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 *:arrives *:shrink-0 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label={t('recommended.filterLabel')}>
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
          <LoadError title={t('recommended.loadError')} onRetry={onRetry} />
        ) : templates === null ? (
          <TemplateCardsSkeleton />
        ) : (
          <>
            <TemplateSection
              key={`builtin:${filter}`}
              order={builtin.map((template) => template.id).join('|')}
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
                    href={setUpHref(template.id)}
                    onSetUp={() => onSetUp(template.id)}
                  />
                ))
              )}
            </TemplateSection>

            <TemplateSection
              key={`office:${filter}`}
              order={office.map((template) => template.id).join('|')}
              heading={t('recommended.officeHeading')}
              hint={t('recommended.officeHint')}
              testId="recommended-office"
            >
              {office.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  href={setUpHref(template.id)}
                  onSetUp={() => onSetUp(template.id)}
                  manage={
                    template.canEdit ? (
                      <OfficeTemplateMenu
                        projectId={projectId}
                        template={template}
                        onChanged={onChanged}
                        onDeleted={onDeleted}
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
  )
}

function TemplateSection({
  heading,
  hint,
  testId,
  order,
  children,
}: {
  order: string
  heading: string
  hint: string
  testId: string
  children: React.ReactNode
}): JSX.Element {
  const cardsRef = useRef<HTMLDivElement>(null)
  return (
    <section className="flex flex-col gap-3" aria-label={heading} data-testid={testId}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-section">{heading}</h2>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </div>
      <MovingRows listRef={cardsRef} order={order}>
        <div ref={cardsRef} className={TEMPLATE_GRID}>{children}</div>
      </MovingRows>
    </section>
  )
}

function TemplateCard({
  template,
  href,
  onSetUp,
  manage = null,
}: {
  template: TaskTemplateView
  href: string | null
  onSetUp: () => void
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
            <Link
              href={href}
              onNavigate={(event) => {
                event.preventDefault()
                onSetUp()
              }}
            >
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
    <div className="flex flex-col gap-3" aria-hidden="true">
      <div className="flex h-6 items-center">
        <Skeleton className="h-4 w-40" />
      </div>
      <div className={TEMPLATE_GRID}>
        {[0, 1, 2].map((key) => (
          <div key={key} className="bg-sheet min-h-35 rounded-lg p-4 shadow-sm">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="mt-3 h-3.5 w-4/5" />
            <Skeleton className="mt-6 h-3.5 w-3/5" />
          </div>
        ))}
      </div>
    </div>
  )
}
