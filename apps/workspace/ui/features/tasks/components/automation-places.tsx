'use client'

import type { JSX } from 'react'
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
  onTasks?: () => void
}

export function AutomationPlaces({ projectId, basePath, pathname, onTasks }: AutomationPlacesProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const hrefs = automationHrefs(projectId, basePath)
  const items: SectionNavItem[] = [
    { key: 'tasks', href: hrefs.tasks, icon: ListChecks, label: t('places.tasks'), onNavigate: onTasks },
    { key: 'recommended', href: hrefs.recommended, icon: Wand2, label: t('places.recommended') },
    { key: 'skills', href: hrefs.skills, icon: Sparkles, label: t('places.skills') },
  ]
  return (
    <ProjectSectionTabs>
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
    </ProjectSectionTabs>
  )
}
