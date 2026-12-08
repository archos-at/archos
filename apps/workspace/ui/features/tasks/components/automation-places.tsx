'use client'

import type { JSX, ReactNode } from 'react'
import { ListChecks, Sparkles, Wand2 } from 'lucide-react'
import { ProjectSectionTabs } from '@/components/shell/project-section-frame'
import { SectionNav, type SectionNavItem } from '@/components/shell/section-nav'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { automationHrefs } from '../lib/automation-hrefs'

interface AutomationPlacesProps {
  projectId: string
  basePath?: string
  pathname?: string
  tools?: ReactNode
}

export function AutomationPlaces({ projectId, basePath, pathname, tools }: AutomationPlacesProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const hrefs = automationHrefs(projectId, basePath)
  const items: SectionNavItem[] = [
    { key: 'tasks', href: hrefs.tasks, icon: ListChecks, label: t('places.tasks') },
    { key: 'recommended', href: hrefs.recommended, icon: Wand2, label: t('places.recommended') },
    { key: 'skills', href: hrefs.skills, icon: Sparkles, label: t('places.skills') },
  ]
  return (
    <ProjectSectionTabs>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <SectionNav
            label={t('places.label')}
            items={items}
            rootHref={hrefs.tasks}
            pillId="automation-places-pill"
            orientation="tabs"
            pathname={pathname}
            words
            data-testid="automation-places"
          />
        </div>
        {tools}
      </div>
    </ProjectSectionTabs>
  )
}
