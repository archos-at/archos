'use client'

import type { JSX } from 'react'
import * as React from 'react'
import { usePathname } from 'next/navigation'

import { OfflineNotice } from './offline-notice'
import { ProductTour } from '@/features/onboarding/components/product-tour'
import { FeedbackProvider } from '@/features/product-feedback/components'
import { useVisualViewport } from '@/hooks/use-visual-viewport'
import { cn } from '@/lib/utils'
import { AppSidebar } from './app-sidebar'
import { PhonePlaceProvider, PhoneProjectProvider } from './phone-floating-bar'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { useInsideProgram } from './inside-program'
import { useRecordLastPlace } from './last-place'
import { PageSwipe } from './page-swipe'
import { useRailSide, type RailSide } from './rail-side'
import { onSideChat } from './shell-side'
import { OpenSetupsProvider, type OpenSetups } from './setup-progress'
import { useKeyboardUp } from './use-keyboard-up'
import { useStandingSide } from './use-standing-side'
import { ProjectOverviewWindow } from './project-overview-window'
import { shellAccount } from './shell-account'
import type { OverviewProject } from '@/lib/projects/overview-project'
import type { SidebarUser } from './sidebar-user-menu'
import { NO_TOURS, type TourEligibility } from '@/lib/onboarding/product-tour'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'

const EMPTY_ACTIVITY: Record<string, string> = {}
const NO_SETUPS: OpenSetups = {}

export interface AppShellChromeProps {
  projects: OverviewProject[]
  projectsFailed?: boolean
  projectActivity?: Record<string, string>
  openSetups?: OpenSetups
  /** What the project overview shows under its projects („Kürzlich gelöscht“). */
  projectOverviewAfter?: React.ReactNode
  user?: SidebarUser
  organizationName?: string | null
  officeCountry?: string | null
  authRequired: boolean
  organizations?: SwitchableOrganization[]
  canManageOrganization: boolean
  canManagePlatform: boolean
  canAccessOfficeShelf: boolean
  canAccessOfficeStandards?: boolean
  canAccessInbox: boolean
  showAutomation: boolean
  inboundMail?: boolean
  tours: TourEligibility
  lastSide?: RailSide
  children: React.ReactNode
  overlay: React.ReactNode
  /** The phone menu button's mark: the app layer computes it from the Postfach and the product team's news. */
  phoneMenuMark?: React.ReactNode
}

export function AppShellChrome({
  children,
  overlay,
  ...chrome
}: AppShellChromeProps): JSX.Element {
  const pathname = usePathname() ?? ''
  useRecordLastPlace(pathname)
  const settleSide = useRailSide((state) => state.settle)
  React.useEffect(() => settleSide(), [pathname, settleSide])

  const projectIds = React.useMemo(() => chrome.projects.map((project) => project.id), [chrome.projects])
  const { side, onSide } = useStandingSide(pathname, chrome.lastSide, projectIds)
  const { mode, projectId } = side
  const stand = useRailSide((state) => state.stand)
  React.useEffect(() => {
    stand({ mode, projectId })
    return () => stand(null)
  }, [stand, mode, projectId])

  const inside = useInsideProgram()
  useVisualViewport()
  const account = shellAccount(chrome)

  const keyboardUp = useKeyboardUp()
  const phonePage = onSideChat(pathname, projectId, onSide) ? 'chat' : 'page'
  const t = useTranslations(navCopy)
  const projectName = side.mode === 'project' ? (chrome.projects.find((project) => project.id === projectId)?.name ?? t('railModeProject')) : null
  const placeName = projectName ?? t('railModePersonal')

  return (
    <ProductTour
      canAccessOfficeShelf={chrome.canAccessOfficeShelf}
      canAccessInbox={chrome.canAccessInbox}
      canManageOrganization={chrome.canManageOrganization}
      eligible={inside ? NO_TOURS : chrome.tours}
    >
    <FeedbackProvider userEmail={chrome.user?.email ?? null}>
    <OpenSetupsProvider value={chrome.openSetups ?? NO_SETUPS}>
    <div
      data-phone-page={phonePage}
      data-keyboard={keyboardUp ? 'up' : undefined}
      className={cn(
        'bg-background text-foreground relative flex h-[var(--visual-viewport-bottom,100dvh)] overflow-hidden',
        'flex-col md:flex-row',
        '[--shell-inset-bottom:env(safe-area-inset-bottom)] data-[keyboard=up]:[--shell-inset-bottom:0px]',
        '[--phone-connection-room:0rem] has-[[data-slot=phone-connection]_[data-slot=connection-band]:not([data-presence=connected])]:[--phone-connection-room:2.25rem]',
        '[--phone-top-room:calc(max(0.5rem,env(safe-area-inset-top))+3.5rem+var(--phone-connection-room))] max-md:data-[phone-page=page]:[--phone-main-top:var(--phone-top-room)]',
      )}
    >
      <PhonePlaceProvider value={placeName}>
      <PhoneProjectProvider value={onSide ? projectName : null}>
      <AppSidebar
        projectId={projectId}
        onSide={onSide}
        projects={chrome.projects}
        {...account}
        canAccessOfficeShelf={chrome.canAccessOfficeShelf}
        canAccessOfficeStandards={chrome.canAccessOfficeStandards}
        canAccessInbox={chrome.canAccessInbox}
        showAutomation={chrome.showAutomation}
        inboundMailEnabled={chrome.inboundMail}
        phoneMenuMark={chrome.phoneMenuMark}
      />
      {children}
      <PageSwipe side={mode} />
      </PhoneProjectProvider>
      </PhonePlaceProvider>
      <React.Suspense fallback={null}>
        <ProjectOverviewWindow
          projects={chrome.projects}
          failed={chrome.projectsFailed}
          viewerActivity={chrome.projectActivity ?? EMPTY_ACTIVITY}
          officeCountry={chrome.officeCountry}
          after={chrome.projectOverviewAfter}
        />
      </React.Suspense>
      {overlay}
      <OfflineNotice />
    </div>
    </OpenSetupsProvider>
    </FeedbackProvider>
    </ProductTour>
  )
}
