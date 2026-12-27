'use client'

import type { JSX } from 'react'
import { use } from 'react'
import { notFound, useSearchParams } from 'next/navigation'
import { ProjectSectionFrame, ProjectSectionTabs } from '@/components/shell/project-section-frame'
import { SectionNav } from '@/components/shell/section-nav'
import {
  Brain,
  FileStack,
  Gauge,
  GitCompareArrows,
  LayoutDashboard,
  Palette,
  Sparkles,
  Users,
} from 'lucide-react'
import { DocumentsSettings } from '@/features/projects/components/settings/documents-settings'
import { ProjectOverview } from '@/features/projects/components/overview/project-overview'
import { InboundMailAddressRow } from '@/features/inbound-mail/components/inbound-mail-address'
import type { InboundMailAddressView } from '@/lib/inbound-mail/inbound-mail-wire'
import { MembersSettings } from '@/features/projects/components/settings/members-settings'
import { MemorySettings } from '@/features/projects/components/settings/memory-settings'
import { UsageSettings } from '@/features/projects/components/settings/usage-settings'
import {
  visibleSettingsSections,
  type ProjectSettingsSectionKey,
} from '@/features/projects/lib/settings-sections'
import type { ProjectProfile } from '@/lib/project-profile/types'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import { FIXTURE_PROJECT_ID, FIXTURE_USER_ID, HISTORY } from '../../_fixtures/upload-batches'
import { SIMILAR_PAGE } from '../../_fixtures/similar-projects'
import { SimilarProjects } from '@/features/references/components/similar-projects'
import { SimilarProjectsRow } from '@/features/projects/components/overview/section-rows'
import { answerProjectRecord, useDevProjectRecord } from '../../_fixtures/project-record'
import { answerDesignSystem } from '../../_fixtures/design-system'
import { DesignSystemEditor } from '@/features/design-systems'

const MAIL_ADDRESS = 'project+wohnbau-mariahilf.k3x7q2m5p4ab@inbox.example.org'
const MAIL_ADDRESS_VIEW: InboundMailAddressView = {
  state: 'active',
  address: MAIL_ADDRESS,
  canManage: true,
  lastReceivedAt: '2026-05-02T10:00:00Z',
  receivedCount: 12,
  droppedLast30Days: 0,
  ownDomainVerifiedShare: null,
  forwardedFrom: [],
}

const PROJECT_ID = FIXTURE_PROJECT_ID

const fact = (value: string | number | string[]) => ({
  value,
  confidence: 'confirmed' as const,
  source: 'onboarding' as const,
  updatedAt: '2026-03-01T09:00:00Z',
})

const PROFILE: ProjectProfile = {
  facts: {
    'uses@bldg1': fact(['residential']),
    'building_class@bldg1': fact(4),
    'escape_level_m@bldg1': fact(9.5),
    'storeys_below_ground@bldg1': fact(1),
  },
  goals: {},
  unknowns: ['Stellplatznachweis'],
  assumptions: {
    energieausweis: {
      value: 'Neubau nach OIB-RL 6',
      status: 'unconfirmed',
      reason: 'Neubau ohne Angabe zur Energieeffizienz',
      source: 'agent_suggested',
      updatedAt: '2026-03-02T09:00:00Z',
    },
  },
}

const PROFILE_DATA = {
  id: PROJECT_ID,
  profile: PROFILE,
  profileDisplay: {
    title: 'Wohnbau Mariahilf',
    summary:
      'Wohngebäude der Gebäudeklasse 4 in Wien Mariahilf mit oberstem Fluchtniveau bei 9,8 m; Neubau, offene Bauweise, 14 Wohneinheiten.',
    summaryLocale: 'de',
  },
}

const usage = (blocked: string | null): ProjectUsage => ({
  unit: 'credit',
  day: { amount: blocked ? 40 : 12.4, events: 18 },
  month: { amount: 286.5, events: 412 },
  perModel: [
    { model: 'anthropic/claude-sonnet-5-5', month: { amount: 214.2, events: 280 } },
    { model: 'openai/text-embedding-3-large', month: { amount: 51.8, events: 96 } },
    { model: 'anthropic/claude-haiku-5-5', month: { amount: 20.5, events: 36 } },
  ],
  projectLimit: { unit: 'credit', dailyLimit: 40, monthlyLimit: 600 },
  orgLimit: { unit: 'credit', dailyLimit: 200, monthlyLimit: 4000 },
  blockedScope:
    blocked === 'project' ? 'project' : blocked === 'organization' ? 'organization' : null,
})

const MEMORY = { count: 1, toReview: 0, shown: [{ id: 'mem1', content: 'Bauherr bevorzugt Sichtbeton an der Nordfassade.', pinned: true }] }

const ACTIVITY = {
  questionsThisMonth: 84,
  peopleThisMonth: 5,
  daily: Array.from({ length: 30 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 8, 10 + i)).toISOString().slice(0, 10),
    questions:
      (i + 3) % 7 < 5 ? 2 + ((i * 5) % 6) + (i > 12 && i < 20 ? 5 : 0) : i % 3 === 0 ? 1 : 0,
  })),
}

const OVERVIEW_DATA = {
  ...PROFILE_DATA,
  status: 'active' as const,
  lifecycle: {
    status: 'active' as const,
    pausedAt: null,
    closedAt: null,
    closedOutcome: null,
    endedOn: null,
    startedOn: '2026-03' as const,
    suggestedEndedOn: null,
    suggestedOutcome: null,
  },
  name: 'Wohnbau Mariahilf',
  collectionName: 'proj_demo',
  createdAt: '2026-03-01T09:00:00Z',
  documentCount: 128,
  totalFileSize: 2_480_000_000,
  recentDocuments: [
    {
      id: 'd1',
      filename: 'Einreichplan_GR_EG.pdf',
      fileSize: 2_100_000,
      contentType: 'application/pdf',
      status: 'completed',
      createdAt: new Date('2026-10-08T14:00:00Z'),
    },
    {
      id: 'd2',
      filename: 'Bebauungsplan_7B.pdf',
      fileSize: 890_000,
      contentType: 'application/pdf',
      status: 'completed',
      createdAt: new Date('2026-10-07T12:00:00Z'),
    },
    {
      id: 'd3',
      filename: 'Statik_Vorbemessung.xlsx',
      fileSize: 120_000,
      contentType: 'application/vnd.ms-excel',
      status: 'completed',
      createdAt: new Date('2026-10-03T09:00:00Z'),
    },
  ],
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __settingsShim?: boolean }
  if (!w.__settingsShim) {
    w.__settingsShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const read = (init?.method ?? (input instanceof Request ? input.method : 'GET')) === 'GET'
      const projectRecord = await answerProjectRecord(PROJECT_ID, url, init)
      if (projectRecord) return projectRecord
      const designSystem = await answerDesignSystem(PROJECT_ID, url, init)
      if (designSystem) return designSystem
      if (read && url === `/api/projects/${PROJECT_ID}/uploads`)
        return Response.json({ uploads: HISTORY })
      if (read && url.endsWith('/inbound-mail-address')) return Response.json(MAIL_ADDRESS_VIEW)
      if (read && url.startsWith(`/api/projects/${PROJECT_ID}/members`)) {
        return Response.json({
          members: [
            {
              assignmentId: 'm1',
              organizationMembershipId: 'me',
              userId: 'user-anna',
              profilePictureUrl: null,
              name: 'Anna Berger',
              email: 'anna@buero.at',
              role: 'project-admin',
            },
            {
              assignmentId: 'm2',
              organizationMembershipId: 'u2',
              userId: 'user-markus',
              profilePictureUrl: null,
              name: 'Markus Klein',
              email: 'markus@buero.at',
              role: 'project-editor',
            },
          ],
        })
      }
      if (read && url === `/api/projects/${PROJECT_ID}/memory`) {
        return Response.json({
          items: [
            {
              id: 'mem1',
              content: 'Bauherr bevorzugt Sichtbeton an der Nordfassade.',
              kind: 'preference',
              scope: 'project',
              confidence: 'high',
              createdAt: '2026-05-02T10:00:00Z',
              updatedAt: '2026-05-02T10:00:00Z',
              lastReferencedAt: null,
              pinned: true,
            },
          ],
        })
      }
      if (/\/(generate-summary|profile\/patches)$/.test(url)) return Response.json({})
      return real(input, init)
    }
  }
}

const ICONS = {
  overview: LayoutDashboard,
  members: Users,
  memory: Brain,
  skills: Sparkles,
  usage: Gauge,
  documents: FileStack,
  design: Palette,
  references: GitCompareArrows,
} as const

const LABELS: Record<ProjectSettingsSectionKey, string> = {
  overview: 'Overview',
  members: 'Members',
  memory: 'Memory',
  skills: 'Skills',
  usage: 'Usage & budget',
  documents: 'Documents & index',
  design: 'Appearance',
  references: 'Similar projects',
}

export default function SettingsDevPage({
  params,
}: {
  params: Promise<{ section?: string[] }>
}): JSX.Element {
  const { section } = use(params)
  const search = useSearchParams()
  if (process.env.NODE_ENV !== 'development') notFound()

  const admin = search.get('as') !== 'viewer'
  const projectRecord = useDevProjectRecord()
  const suffix = admin ? '' : '?as=viewer'
  const sections = visibleSettingsSections({ manageMembers: admin, manageBudget: admin })
  const current = (section?.[0] ?? 'overview') as ProjectSettingsSectionKey
  if (!sections.includes(current)) notFound()

  const items = sections.map((key) => ({
    key,
    href: `/dev/settings${key === 'overview' ? '' : `/${key}`}${suffix}`,
    icon: ICONS[key],
    label: LABELS[key],
  }))

  return (
    <main className="bg-background h-dvh" data-testid="settings-preview">
      <ProjectSectionFrame projectId={PROJECT_ID} projectName="Wohnbau Mariahilf" pathname={`/app/projects/${PROJECT_ID}/settings`}>
      <div className="listing-container flex flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
        <ProjectSectionTabs>
          <SectionNav
            label="Project settings"
            items={items}
            rootHref="/dev/settings"
            pillId="dev-settings-pill"
            orientation="tabs"
            track
            wordsOnPhone
          />
        </ProjectSectionTabs>
        <div className="min-w-0">
          {current === 'overview' && (
            <ProjectOverview
              data={OVERVIEW_DATA}
              activity={ACTIVITY}
              usage={admin ? usage(search.get('blocked')) : null}
              memory={MEMORY}
              access={{
                manage: admin,
                changeStatus: admin,
                writeMemory: admin,
                editProfile: admin,
                manageMembers: admin,
              }}
              projectRecord={{ ...projectRecord, canEdit: admin, canErase: admin }}
              inboundMailAddress={
                admin ? <InboundMailAddressRow projectId={OVERVIEW_DATA.id} projectName="Wohnbau Mariahilf" address={MAIL_ADDRESS} /> : undefined
              }
              similar={
                <SimilarProjectsRow
                  page={SIMILAR_PAGE}
                  href={`/dev/settings/references${suffix}`}
                />
              }
            />
          )}
          {current === 'members' && (
            <MembersSettings projectId={PROJECT_ID} currentMembershipId="me" />
          )}
          {current === 'memory' && <MemorySettings projectId={PROJECT_ID} canWrite={admin} />}
          {current === 'usage' && (
            <UsageSettings
              projectId={PROJECT_ID}
              usage={usage(search.get('blocked'))}
              activity={ACTIVITY}
              canEditLimit={admin}
            />
          )}
          {current === 'design' && <DesignSystemEditor projectId={PROJECT_ID} canManage={admin} designsInChat />}
          {current === 'references' && <SimilarProjects projectId={PROJECT_ID} page={SIMILAR_PAGE} />}
          {current === 'documents' && (
            <DocumentsSettings
              projectId={PROJECT_ID}
              currentUserId={FIXTURE_USER_ID}
              canReindex={admin}
              showKnowledgeLink
            />
          )}
        </div>
      </div>
      </ProjectSectionFrame>
    </main>
  )
}
