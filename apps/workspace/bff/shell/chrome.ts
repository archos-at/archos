import 'server-only'

import { getUserSession } from '@/lib/auth/session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getNavFlags, type NavFlags } from '@/lib/authz/nav'
import {
  isIfcModelsEnabled,
  isInboundMailEnabled,
  isAutomationEnabled,
} from '@/lib/authz/feature-flags'
import { listProjects } from '@/lib/projects/service'
import { overviewOrder } from '@/lib/projects/overview-order'
import { toOverviewProject, type OverviewProject } from '@/lib/projects/overview-project'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { bestEffort } from '@/lib/best-effort'
import { getOrganizationDisplayName, switchableOrganizations } from '@/lib/organizations/service'
import { ensureOrganizationRow } from '@/lib/organizations/home-country-row'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { isAuthRequired } from '@/lib/auth/auth-required'
import { resolveTourEligibility } from '@/lib/onboarding/tour-eligibility'
import { NO_TOURS, type TourEligibility } from '@/lib/onboarding/product-tour'
import { resolveWhatsNewNotice } from '@/lib/release-notes/summary-notice'
import type { WhatsNewNoticeState } from '@/lib/release-notes/release-notes-wire'
import type { SidebarUser } from '@/components/shell/sidebar-user-menu'
import { officeInks } from '@/lib/person-inks/repository'
import type { PersonInks } from '@/lib/person-inks/wire'

export interface ShellChrome {
  projects: OverviewProject[]
  /** When the viewer last worked in each project, ISO; the overview orders and dates its rows by it. */
  projectActivity: Record<string, string>
  user?: SidebarUser
  organizationName: string | null
  organizations: SwitchableOrganization[]
  navFlags: NavFlags
  showAutomation: boolean
  showModels: boolean
  inboundMail: boolean
  authRequired: boolean
  tours: TourEligibility
  whatsNew: WhatsNewNoticeState | null
  personInks: PersonInks
}

const EMPTY_NAV_FLAGS: NavFlags = {
  canManageOrganization: false,
  canViewOrganization: false,
  canManagePlatform: false,
  canAccessOfficeShelf: false,
  canAccessOfficeStandards: false,
  canCollaborate: false,
  canAccessInbox: false,
  canManageCompliance: false,
}

function emptyChrome(): ShellChrome {
  return {
    projects: [],
    projectActivity: {},
    user: undefined,
    organizationName: null,
    organizations: [],
    navFlags: EMPTY_NAV_FLAGS,
    showAutomation: false,
    showModels: false,
    inboundMail: false,
    authRequired: isAuthRequired(),
    tours: NO_TOURS,
    whatsNew: null,
    personInks: {},
  }
}

interface ShellProjects {
  projects: OverviewProject[]
  activity: Record<string, string>
}

async function loadShellProjects(session: AuthorizedSession): Promise<ShellProjects> {
  try {
    const visible = await listProjects(session)
    const activity =
      (await bestEffort('shell project activity', () =>
        lastProjectActivityByUser(
          session.organizationId,
          session.userId,
          visible.map((project) => project.id)
        )
      )) ?? {}
    return { projects: overviewOrder(visible, activity).map(toOverviewProject), activity }
  } catch {
    return { projects: [], activity: {} }
  }
}

export async function resolveShellChrome(): Promise<ShellChrome> {
  let session: Awaited<ReturnType<typeof getUserSession>> = null
  try {
    session = await getUserSession()
  } catch {
    return emptyChrome()
  }
  if (!session) return emptyChrome()

  const authRequired = isAuthRequired()
  const switchable = authRequired
    ? switchableOrganizations(session.organizationId, session.userId)
    : Promise.resolve([])

  const { organizationId, userId } = session
  const personInks = organizationId ? bestEffort('person inks', () => officeInks(organizationId, userId)) : Promise.resolve(null)

  const shellProjects = session.organizationId
    ? loadShellProjects(session as AuthorizedSession)
    : Promise.resolve<ShellProjects>({ projects: [], activity: {} })

  let navFlags = EMPTY_NAV_FLAGS
  try {
    navFlags = await getNavFlags(session)
  } catch {
    // page that 500s because a capability lookup was slow or down.
  }

  const { projects, activity: projectActivity } = await shellProjects

  let organizationName: string | null = null
  try {
    if (session.organizationId) void ensureOrganizationRow(session.organizationId)
    organizationName = await getOrganizationDisplayName(session.organizationId)
  } catch {
    organizationName = null
  }

  const tours = session.organizationId
    ? await resolveTourEligibility(session as AuthorizedSession)
    : NO_TOURS
  const whatsNew = session.organizationId
    ? await resolveWhatsNewNotice(session as AuthorizedSession, tours)
    : null

  return {
    projects,
    projectActivity,
    user: { name: session.name, email: session.email },
    organizationName,
    organizations: await switchable,
    navFlags,
    showAutomation: isAutomationEnabled(session),
    showModels: isIfcModelsEnabled(session),
    inboundMail: isInboundMailEnabled(session),
    authRequired,
    tours,
    whatsNew,
    personInks: (await personInks) ?? {},
  }
}
