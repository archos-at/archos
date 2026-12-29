import 'server-only'

import { getUserSession } from '@/lib/auth/session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { getNavFlags, type NavFlags } from '@/lib/authz/nav'
import {
  isCadConnectorEnabled,
  isFileServerEnabled,
  isInboundMailEnabled,
  isAutomationEnabled,
  isSkillsEnabled,
} from '@/lib/authz/feature-flags'
import { listProjects } from '@/lib/projects/service'
import { overviewOrder } from '@/lib/projects/overview-order'
import { toOverviewProject, type OverviewProject } from '@/lib/projects/overview-project'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { listOpenIntakes } from '@/lib/project-intake/repository'
import type { SetupStep } from '@/lib/project-intake/types'
import { bestEffort } from '@/lib/best-effort'
import { offersTo, type OffersToPerson } from '@/lib/features/offers-of'
import { isSetupOffered } from '@/lib/cad/offer'
import { getOrganizationDisplayName, switchableOrganizations } from '@/lib/organizations/service'
import { findOrganization } from '@/lib/organizations/repository'
import { ensureOrganizationRow } from '@/lib/organizations/home-country-row'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { isAuthRequired } from '@/lib/auth/auth-required'
import { resolveTourEligibility } from '@/lib/onboarding/tour-eligibility'
import { NO_TOURS, toursWithoutFirstSteps, type TourEligibility } from '@/lib/onboarding/product-tour'
import { resolveWhatsNewNotice } from '@/lib/release-notes/summary-notice'
import type { WhatsNewNoticeState } from '@/lib/release-notes/release-notes-wire'
import type { SidebarUser } from '@/components/shell/sidebar-user-menu'
import { officeInks } from '@/lib/person-inks/repository'
import type { PersonInks } from '@/lib/person-inks/wire'

export interface ShellChrome {
  projects: OverviewProject[]
  projectsFailed: boolean
  /** When the viewer last worked in each project, ISO; the overview orders and dates its rows by it. */
  projectActivity: Record<string, string>
  /** Projects whose setup is unfinished, with the step each was left on: the rail draws it with the first paint. */
  openSetups: Record<string, SetupStep | null>
  user?: SidebarUser
  organizationName: string | null
  officeCountry: string | null
  organizations: SwitchableOrganization[]
  navFlags: NavFlags
  showAutomation: boolean
  inboundMail: boolean
  authRequired: boolean
  tours: TourEligibility
  whatsNew: WhatsNewNoticeState | null
  personInks: PersonInks
  cadSetupOffered: boolean
  cadAvailable: boolean
  officeServer: boolean
  officeLook: OfficeLookRights
  featureOffers: OffersToPerson | null
}

export interface OfficeLookRights {
  canManage: boolean
  designsInChat: boolean
  holder: string | null
}

const NO_OFFICE_LOOK: OfficeLookRights = { canManage: false, designsInChat: false, holder: null }

const EMPTY_NAV_FLAGS: NavFlags = {
  canManageOrganization: false,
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
    projectsFailed: false,
    projectActivity: {},
    openSetups: {},
    user: undefined,
    organizationName: null,
    officeCountry: null,
    organizations: [],
    navFlags: EMPTY_NAV_FLAGS,
    showAutomation: false,
    inboundMail: false,
    authRequired: isAuthRequired(),
    tours: NO_TOURS,
    whatsNew: null,
    personInks: {},
    cadSetupOffered: false,
    cadAvailable: false,
    officeServer: false,
    officeLook: NO_OFFICE_LOOK,
    featureOffers: null,
  }
}

interface ShellProjects {
  projects: OverviewProject[]
  failed: boolean
  activity: Record<string, string>
  openSetups: Record<string, SetupStep | null>
  createdProject: boolean
}

const NO_PROJECTS: ShellProjects = { projects: [], failed: false, activity: {}, openSetups: {}, createdProject: false }

async function loadShellProjects(session: AuthorizedSession): Promise<ShellProjects> {
  const visible = await bestEffort('shell projects', () => listProjects(session))
  if (!visible) return { ...NO_PROJECTS, failed: true }
  const ids = visible.map((project) => project.id)
  const [activity, intakes] = await Promise.all([
    bestEffort('shell project activity', () =>
      lastProjectActivityByUser(session.organizationId, session.userId, ids)
    ),
    bestEffort('shell open setups', () => listOpenIntakes(session.organizationId, ids)),
  ])
  return {
    projects: overviewOrder(visible, activity ?? {}).map(toOverviewProject),
    failed: false,
    activity: activity ?? {},
    openSetups: Object.fromEntries((intakes ?? []).map((intake) => [intake.projectId, intake.setupStep])),
    createdProject: visible.some((project) => project.createdBy === session.userId),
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

  const cadSetupOffered = organizationId ? bestEffort('the offer to set the CAD program up', () => isSetupOffered(session as AuthorizedSession)) : null

  const featureOffers = organizationId ? bestEffort('feature offers', () => offersTo(session as AuthorizedSession)) : null

  const shellProjects = session.organizationId
    ? loadShellProjects(session as AuthorizedSession)
    : Promise.resolve(NO_PROJECTS)

  const office = organizationId ? bestEffort('shell office', () => findOrganization(organizationId)) : null

  let navFlags = EMPTY_NAV_FLAGS
  try {
    navFlags = await getNavFlags(session)
  } catch {
    navFlags = EMPTY_NAV_FLAGS
  }

  const { projects, failed: projectsFailed, activity: projectActivity, openSetups, createdProject } = await shellProjects

  let organizationName: string | null = null
  try {
    if (session.organizationId) void ensureOrganizationRow(session.organizationId)
    organizationName = await getOrganizationDisplayName(session.organizationId)
  } catch {
    organizationName = null
  }

  const unseenTours = session.organizationId
    ? await resolveTourEligibility(session as AuthorizedSession)
    : NO_TOURS
  const tours = toursWithoutFirstSteps(unseenTours, { seesProjects: projects.length > 0, createdProject })
  const whatsNew = session.organizationId
    ? await resolveWhatsNewNotice(session as AuthorizedSession, unseenTours)
    : null

  return {
    projects,
    projectsFailed,
    projectActivity,
    openSetups,
    user: { name: session.name, email: session.email },
    organizationName,
    officeCountry: (await office)?.homeCountry ?? null,
    organizations: await switchable,
    navFlags,
    showAutomation: isAutomationEnabled(session),
    inboundMail: isInboundMailEnabled(session),
    authRequired,
    tours,
    whatsNew,
    personInks: (await personInks) ?? {},
    cadSetupOffered: (await cadSetupOffered) ?? false,
    cadAvailable: Boolean(organizationId) && isCadConnectorEnabled(session),
    officeServer: Boolean(organizationId) && isFileServerEnabled(session),
    officeLook: organizationId
      ? {
          canManage: hasPermission(session, ORG_PERMISSIONS.designSystemsManage),
          designsInChat: isSkillsEnabled(session),
          holder: `${organizationId}:${userId}`,
        }
      : NO_OFFICE_LOOK,
    featureOffers: await featureOffers,
  }
}
