import type { JSX } from 'react'
import { type ReactNode } from 'react'
import { cookies } from 'next/headers'
import { AppShellChrome } from '@/components/shell/app-shell-chrome'
import { RailChatsProvider } from '@/features/layout/components/rail-chats-provider'
import { ChatResumeRecorder } from '@/features/chat/components/chat-resume-recorder'
import { WaitingTextField } from '@/features/chat/components/WaitingTextField'
import { CadOfferProvider } from '@/features/cad'
import { WhatsNewNoticeInShell } from '@/features/whats-new/components'
import { RouteFocus } from '@/shared/components/route-focus'
import { PageArrivals } from '@/components/shell/page-arrivals'
import { MainScrollMemory } from '@/components/shell/main-scroll-memory'
import { LAST_PLACE_COOKIE } from '@/components/shell/landing'
import { sideOfLastPlace } from '@/components/shell/shell-side'
import { resolveShellChrome } from '@/lib/shell/chrome'
import { getUserSession } from '@/lib/auth/session'
import { isConnectorsEnabled } from '@/lib/authz/feature-flags'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { RecentlyDeleted } from '@/features/projects/components/recently-deleted'
import { CadWayIn } from '@/components/shell/cad-way-in'
import { OfficeLookProvider } from '@/features/design-systems/office-look'
import { ShellNormDialog } from './shell-norm-dialog'
import { PhoneMenuMark } from './phone-menu-mark'
import { PersonInks } from '@/components/ui/person-inks'

export default async function AppShellLayout({
  children,
  overlay,
}: {
  children: ReactNode
  overlay: ReactNode
}): Promise<JSX.Element> {
  const { chrome, showConnectors } = await runWithTenantSlot(async () => {
    const session = await getUserSession().catch(() => null)
    return { chrome: await resolveShellChrome(), showConnectors: Boolean(session?.organizationId && isConnectorsEnabled(session)) }
  })
  const projectIds = chrome.projects.map((project) => project.id)
  const lastSide = sideOfLastPlace((await cookies()).get(LAST_PLACE_COOKIE)?.value, projectIds)

  return (
    <RailChatsProvider projectIds={projectIds}>
    <OfficeLookProvider officeName={chrome.organizationName} rights={chrome.officeLook}>
    <ShellNormDialog>
    <CadOfferProvider offered={chrome.cadSetupOffered}>
    <CadWayIn open={chrome.cadAvailable}>
    <AppShellChrome
      projects={chrome.projects}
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
      canViewOrganization={chrome.navFlags.canViewOrganization}
      canManagePlatform={chrome.navFlags.canManagePlatform}
      showConnectors={showConnectors}
      canAccessOfficeShelf={chrome.navFlags.canAccessOfficeShelf}
      canAccessOfficeStandards={chrome.navFlags.canAccessOfficeStandards}
      canAccessInbox={chrome.navFlags.canAccessInbox}
      showAutomation={chrome.showAutomation}
      showModels={chrome.showModels}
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
        className="page-slot bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-md:pt-[var(--phone-main-top,0px)]"
      >
        <RouteFocus />
        <PageArrivals />
        <MainScrollMemory />
        {children}
      </main>
      {/* The newest weekly summary, once (ADR-0156): inside the chrome, so it can wait out a tour. */}
      <WhatsNewNoticeInShell state={chrome.whatsNew} />
      <ChatResumeRecorder />
      <WaitingTextField />
      <PersonInks inks={chrome.personInks} />
    </AppShellChrome>
    </CadWayIn>
    </CadOfferProvider>
    </ShellNormDialog>
    </OfficeLookProvider>
    </RailChatsProvider>
  )
}
