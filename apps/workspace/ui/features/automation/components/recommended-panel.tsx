'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { listTaskTemplates } from '@/adapters/api/jobs-client'
import type { TaskTemplateView } from '@/lib/task-templates/wire'
import { AutomationPlaces, automationHrefs } from '@/features/tasks'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { TemplateCards } from './template-cards'
import { TemplateSetUp } from './template-set-up'

interface RecommendedPanelProps {
  projectId: string
  canManageJobs: boolean
  basePath?: string
  pathname?: string
}

const openWithoutServerRender = (href: string): void => window.history.pushState(null, '', href)

export function RecommendedPanel({ projectId, canManageJobs, basePath, pathname }: RecommendedPanelProps): JSX.Element {
  const [templates, setTemplates] = useState<TaskTemplateView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const router = useRouter()
  const hrefs = automationHrefs(projectId, basePath)
  const asked = useSearchParams().get('template')
  const picked = templates?.find((template) => template.id === asked) ?? null
  const settingUp = canManageJobs && asked !== null && (picked !== null || (templates === null && !failed))
  const t = useTranslations(tasksCopy)
  const askedInVain = asked !== null && templates !== null && picked === null
  useEffect(() => {
    if (!askedInVain) return
    toast.error(t('recommended.unknown'), { id: 'template-gone' })
    window.history.replaceState(null, '', automationHrefs(projectId, basePath).recommended)
  }, [askedInVain, projectId, basePath, t])

  const load = useCallback(() => {
    setFailed(false)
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

  const scrollerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0
  }, [settingUp])
  useSwapFade(scrollerRef, settingUp ? (picked ? 'form' : 'waiting') : 'cards')

  return (
    <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="recommended-panel">
      <AutomationPlaces projectId={projectId} basePath={basePath} pathname={pathname} />
      {settingUp ? (
        <TemplateSetUp
          key={asked}
          projectId={projectId}
          template={picked}
          onSaved={(task) => router.push(hrefs.task(task.id))}
          onLeave={() => openWithoutServerRender(hrefs.recommended)}
        />
      ) : (
        <TemplateCards
          projectId={projectId}
          templates={templates}
          failed={failed && templates === null}
          setUpHref={(templateId) => (canManageJobs ? hrefs.setUp(templateId) : null)}
          onSetUp={(templateId) => openWithoutServerRender(hrefs.setUp(templateId))}
          onRetry={load}
          onChanged={replace}
          onDeleted={drop}
        />
      )}
    </div>
  )
}
