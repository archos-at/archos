import type { JSX } from 'react'
import { type ReactNode } from 'react'
import { cookies } from 'next/headers'
import { AppShellChrome } from '@/components/shell/app-shell-chrome'
import { RailChatsProvider } from '@/features/layout/components/rail-chats-provider'
import { ChatResumeRecorder } from '@/features/chat/components/chat-resume-recorder'
import { WaitingTextField } from '@/features/chat/components/WaitingTextField'
import { FeatureOffersProvider } from '@/features/feature-offers/offers-provider'
import { CadOfferProvider } from '@/features/cad'
import { UnseenNewsProvider } from '@/components/shell/unseen-news'
import { RouteFocus } from '@/shared/components/route-focus'
import { LoadingHandover } from '@/components/shell/loading-handover'
import { PageArrivals } from '@/components/shell/page-arrivals'
import { MainScrollMemory } from '@/components/shell/main-scroll-memory'
import { PAGE_SCROLL } from '@/components/shell/page-scroll'
import { LAST_PLACE_COOKIE } from '@/components/shell/landing'
import { sideOfLastPlace } from '@/components/shell/shell-side'
import { resolveShellChrome } from '@/lib/shell/chrome'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { OwnPageOffer } from '@/features/documents/components/own-page-offer'
import { RecentlyDeleted } from '@/features/projects/components/recently-deleted'
import { CadWayIn } from '@/components/shell/cad-way-in'
import { OfficeServerReach } from '@/components/shell/office-server-reach'
import { OfficeLookProvider } from '@/features/design-systems/office-look'
import { ShellNormDialog } from './shell-norm-dialog'
import { FollowedServerFile } from './followed-server-file'
import { PhoneMenuMark } from './phone-menu-mark'
import { PersonInks } from '@/components/ui/person-inks'

export default async function AppShellLayout({
  children,
  overlay,
}: {
  children: ReactNode
  overlay: ReactNode
}): Promise<JSX.Element> {
  const chrome = await runWithTenantSlot(resolveShellChrome)
  const projectIds = chrome.projects.map((project) => project.id)
  const lastSide = sideOfLastPlace((await cookies()).get(LAST_PLACE_COOKIE)?.value, projectIds)

  return (
    <RailChatsProvider projectIds={projectIds} lastSide={lastSide}>
    <OfficeLookProvider officeName={chrome.organizationName} rights={chrome.officeLook}>
    <UnseenNewsProvider state={chrome.whatsNew}>
    <ShellNormDialog>
    <CadOfferProvider offered={chrome.cadSetupOffered}>
    <FeatureOffersProvider offers={chrome.featureOffers}>
    <CadWayIn open={chrome.cadAvailable}>
    <OfficeServerReach open={chrome.officeServer}>
    <AppShellChrome
      projects={chrome.projects}
      projectsFailed={chrome.projectsFailed}
      projectActivity={chrome.projectActivity}
      openSetups={chrome.openSetups}
      projectOverviewAfter={<RecentlyDeleted canManageCompliance={chrome.navFlags.canManageCompliance} />}
      phoneMenuMark={<PhoneMenuMark canAccessInbox={chrome.navFlags.canAccessInbox} />}
      user={chrome.user}
      organizationName={chrome.organizationName}
      officeCountry={chrome.officeCountry}
      authRequired={chrome.authRequired}
      organizations={chrome.organizations}
      canManageOrganization={chrome.navFlags.canManageOrganization}
      canManagePlatform={chrome.navFlags.canManagePlatform}
      canAccessOfficeShelf={chrome.navFlags.canAccessOfficeShelf}
      canAccessOfficeStandards={chrome.navFlags.canAccessOfficeStandards}
      canAccessInbox={chrome.navFlags.canAccessInbox}
      showAutomation={chrome.showAutomation}
      inboundMail={chrome.inboundMail}
      tours={chrome.tours}
      lastSide={lastSide}
      overlay={overlay}
    >
      {/* `relative` is load-bearing for the docked chat panels: they position
          against this box, so "the inner edge of the rail" is true by
          construction rather than by a CSS variable that had to be published on
          `:root` and guessed at.
          `tabIndex={-1}` makes the landmark programmatically focusable so
          RouteFocus can move focus here on client-side section changes. */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`page-slot bg-background relative flex min-h-0 min-w-0 flex-1 flex-col ${PAGE_SCROLL}`}
      >
        <RouteFocus />
        <PageArrivals />
        <LoadingHandover />
        <MainScrollMemory />
        {children}
      </main>
      <ChatResumeRecorder />
      <WaitingTextField />
      <OwnPageOffer />
      {chrome.officeServer && <FollowedServerFile />}
      <PersonInks inks={chrome.personInks} />
    </AppShellChrome>
    </OfficeServerReach>
    </CadWayIn>
    </FeatureOffersProvider>
    </CadOfferProvider>
    </ShellNormDialog>
    </UnseenNewsProvider>
    </OfficeLookProvider>
    </RailChatsProvider>
  )
}
