'use client'

import type { JSX, MouseEvent, ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

import { ProjectOverview } from '@/components/projects/project-overview'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { PageSheetClose } from '@/components/ui/page-sheet'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { OverviewProject } from '@/lib/projects/overview-project'
import { isOverviewPath, landingPath } from './landing'
import { lastPlace } from './last-place'
import { useProjectOverview } from './project-overview-entry'
import { useShellOverlays } from './shell-overlays'
import { isPlainClick } from '@/shared/utils/plain-click'
import { isCoarsePointer } from '@/components/ui/overlay-focus'

export interface ProjectOverviewWindowProps {
  projects: OverviewProject[]
  failed?: boolean
  viewerActivity: Record<string, string>
  officeCountry?: string | null
  /** What scrolls under the projects („Kürzlich gelöscht“), handed in by the layout. */
  after?: ReactNode
}

export function ProjectOverviewWindow({
  projects,
  failed,
  viewerActivity,
  officeCountry,
  after,
}: ProjectOverviewWindowProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const tCommon = useTranslations(commonCopy)
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const asked = useProjectOverview((state) => state.open)
  const askedCreate = useProjectOverview((state) => state.create)
  const summon = useProjectOverview((state) => state.summon)
  const setAsked = useProjectOverview((state) => state.setOpen)
  const setDrawerOpen = useShellOverlays((state) => state.setMenuOpen)
  const [leaving, setLeaving] = useState(false)
  useBackCloses(asked, () => setAsked(false))

  const shownOn = useRef(pathname)
  useEffect(() => {
    if (shownOn.current === pathname) return
    shownOn.current = pathname
    setAsked(false)
    setLeaving(false)
  }, [pathname, setAsked])

  const onItsOwnPage = isOverviewPath(pathname)
  const open = asked || (onItsOwnPage && !leaving)
  const create = asked ? askedCreate : searchParams?.get('new') === '1'

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) return
      setAsked(false)
      if (!onItsOwnPage) return
      setLeaving(true)
      router.push(landingPath(lastPlace(), projects.map((project) => project.id)))
    },
    [onItsOwnPage, projects, router, setAsked]
  )

  const closeOnOpened = useCallback(() => {
    setAsked(false)
    setDrawerOpen(false)
  }, [setAsked, setDrawerOpen])

  const closeOnLink = useCallback(
    (event: MouseEvent) => {
      if (isPlainClick(event) && (event.target as Element).closest('a[href]')) closeOnOpened()
    },
    [closeOnOpened]
  )

  const search = useRef<HTMLInputElement>(null)
  const startInSearch = (event: Event): void => {
    if (create || isCoarsePointer() || !search.current) return
    event.preventDefault()
    search.current.focus()
  }

  const handleCloseAutoFocus = useCallback((event: Event) => {
    event.preventDefault()
    const target = useProjectOverview.getState().returnFocus
    const back = target?.isConnected ? target : document.getElementById('main-content')
    back?.focus({ preventScroll: true })
  }, [])

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        instant={summon === 'keyboard' || (open && !asked)}
        showCloseButton={false}
        onOpenAutoFocus={startInSearch}
        onCloseAutoFocus={handleCloseAutoFocus}
        onClickCapture={closeOnLink}
        data-testid="project-overview-window"
        className="bg-background flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[820px] md:max-h-[min(84dvh,calc(100dvh-2rem))]"
      >
        <DialogTitle className="sr-only">{t('portfolio.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('portfolio.title')}</DialogDescription>
        <ProjectOverview
          projects={projects}
          failed={failed}
          viewerActivity={viewerActivity}
          autoOpenCreate={create}
          officeCountry={officeCountry}
          closeAction={<PageSheetClose label={tCommon('actions.close')} />}
          searchRef={search}
          onOpen={closeOnOpened}
          after={after}
        />
      </DialogContent>
    </Dialog>
  )
}
