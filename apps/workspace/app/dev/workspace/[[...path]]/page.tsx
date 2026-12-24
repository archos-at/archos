'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Construction } from 'lucide-react'
import { I18nProvider } from '@/i18n'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppShellChrome } from '@/components/shell/app-shell-chrome'
import { PAGE_SCROLL } from '@/components/shell/page-scroll'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { AutomationPanel } from '@/features/automation/components/automation-panel'
import { RecommendedPanel } from '@/features/automation/components/recommended-panel'
import { NO_TOURS } from '@/lib/onboarding/product-tour'
import type { OverviewProject } from '@/lib/projects/overview-project'
import { AUTOMATION_PROJECT_ID, installAutomationShim } from '../../_fixtures/automation'
import { installConnectionHealthFake } from '../../_fixtures/connection-health'
import { installInboxBadgeFake } from '../../_fixtures/inbox-badge'
import { WorkspaceChat } from './workspace-chat'

const PROJECT_NAME = 'Wohnbau Seestadt C4'

const PROJECTS: OverviewProject[] = [
  {
    id: AUTOMATION_PROJECT_ID,
    name: PROJECT_NAME,
    status: 'active',
    profileUpdatedAt: null,
    createdAt: new Date('2026-03-02T09:00:00+01:00'),
    place: 'Wien',
    phase: 'Ausführungsplanung',
    searchText: PROJECT_NAME.toLowerCase(),
  },
  {
    id: 'p2',
    name: 'Sanierung Amtshaus Favoriten',
    status: 'active',
    profileUpdatedAt: null,
    createdAt: new Date('2025-11-12T09:00:00+01:00'),
    place: 'Wien',
    phase: 'Entwurf',
    searchText: 'sanierung amtshaus favoriten',
  },
]

const config: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }

if (process.env.NODE_ENV === 'development') {
  installAutomationShim()
  installInboxBadgeFake(2)
  installConnectionHealthFake()
}

function NotWired(): JSX.Element {
  return (
    <div className="flex flex-1 items-center justify-center p-8" data-testid="workspace-not-wired">
      <EmptyState
        icon={Construction}
        title="In dieser Vorschau nicht angeschlossen"
        description="Hier steht in der App dieser Bereich. Die Vorschau zeigt nur Automatisierung und Chat."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild data-testid="workspace-not-wired-automation">
              <Link href={`/app/projects/${AUTOMATION_PROJECT_ID}/automation`}>Zur Automatisierung</Link>
            </Button>
            <Button asChild variant="secondary" data-testid="workspace-not-wired-chat">
              <Link href={`/app/projects/${AUTOMATION_PROJECT_ID}/chat`}>Zum Chat</Link>
            </Button>
          </div>
        }
      />
    </div>
  )
}

function ProjectPage({ section, place }: { section: string; place: string | undefined }): JSX.Element {
  if (section === 'chat') return <WorkspaceChat projectId={AUTOMATION_PROJECT_ID} />
  return (
    <ProjectSectionFrame projectId={AUTOMATION_PROJECT_ID} projectName={PROJECT_NAME}>
      {section === 'automation' && place === 'recommended' ? (
        <RecommendedPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
      ) : section === 'automation' ? (
        <AutomationPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
      ) : (
        <NotWired />
      )}
    </ProjectSectionFrame>
  )
}

function Unrouted(): JSX.Element {
  return (
    <main className="text-muted-foreground m-auto max-w-md p-8 text-sm" data-testid="workspace-unrouted">
      Diese Vorschau läuft unter <code>/app</code>: <code>WORKSPACE_SHELL_PREVIEW=1</code> in{' '}
      <code>.env.local</code>, dann <code>/app/projects/{AUTOMATION_PROJECT_ID}/automation</code> öffnen.
    </main>
  )
}

export default function WorkspacePreviewPage(): JSX.Element {
  const pathname = usePathname() ?? ''
  const locale = useSearchParams()?.get('locale') === 'en' ? 'en' : 'de'
  if (!pathname.startsWith('/app')) return <Unrouted />
  const [, , scope, projectId, section, place] = pathname.split('/')
  const inProject = scope === 'projects' && projectId === AUTOMATION_PROJECT_ID
  return (
    <I18nProvider key={locale} initialLocale={locale} fixedLocale>
      <AppConfigProvider config={config}>
        <AppShellChrome
          projects={PROJECTS}
          user={{ name: 'Miriam Hofer', email: 'miriam@buero.at' }}
          organizationName="Architekturbüro Nord"
          authRequired={false}
          canManageOrganization={false}
          canViewOrganization
          canManagePlatform={false}
          canAccessOfficeShelf
          canAccessInbox
          showAutomation
          showModels={false}
          tours={NO_TOURS}
          overlay={null}
        >
          <main
            id="main-content"
            tabIndex={-1}
            className={`bg-background relative flex min-h-0 min-w-0 flex-1 flex-col ${PAGE_SCROLL}`}
          >
            {inProject ? <ProjectPage section={section ?? ''} place={place} /> : <NotWired />}
          </main>
        </AppShellChrome>
      </AppConfigProvider>
    </I18nProvider>
  )
}
