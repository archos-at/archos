'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AppSidebar } from '@/components/shell/app-sidebar'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { InputArea } from '@/features/layout/components'
import { useChatStore } from '@/features/chat/store'
import { ProjectSetupWindow } from '@/features/project-intake/components/setup-sheet'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { INTAKE_WAITING } from '../_fixtures/project-intake'
import { PROFILE_REVIEW } from '../_fixtures/project-setup-profile'
import { QUESTIONS_READY } from '../_fixtures/project-setup-questions'
import { READING_RUNNING } from '../_fixtures/project-setup-reading'
import { installConnectionHealthFake } from '../_fixtures/connection-health'
import { installInboxBadgeFake } from '../_fixtures/inbox-badge'
import { FloatingThread } from '../_fixtures/floating-thread'
import { DevRailChats } from '../_fixtures/rail-chats'

installInboxBadgeFake(0)
installConnectionHealthFake()

const PROJECT_ID = 'p-1'
const PROJECT_NAME = 'Aufstockung Lacknergasse'
const PATHNAME = `/app/projects/${PROJECT_ID}/chat`
const PROJECTS = [
  { id: PROJECT_ID, name: PROJECT_NAME },
  { id: 'p-2', name: 'Sanierung Amtshaus Favoriten' },
]
// `?state=waiting|reading|questions|profile`, with `&setup=<step>` to open the window on a step.
const VIEWS: Record<string, IntakeView> = {
  waiting: { ...INTAKE_WAITING, setupStep: 'filing' },
  reading: { ...READING_RUNNING, counts: { ...READING_RUNNING.counts, filedUnread: 4 }, setupStep: 'reading' },
  questions: { ...QUESTIONS_READY, setupStep: 'questions' },
  profile: { ...PROFILE_REVIEW, setupStep: 'profile' },
}
const config: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv(process.env, { projectFormats: true }) }

function fixtureClient(state: string | null): ProjectIntakeClient {
  const view: IntakeView = { ...(VIEWS[state ?? ''] ?? VIEWS.questions), projectId: PROJECT_ID }
  const refused = (): Promise<never> => Promise.reject(new Error('the preview keeps the fixture'))
  return {
    get: async () => view,
    start: refused,
    decide: async () => ({ results: [], intake: view }),
    changeBuilding: refused,
    complete: async () => ({ ...view, status: 'completed' }),
    saveStep: async (_projectId, step) => step,
  }
}

export default function ProjectSetupSheetPreview(): JSX.Element {
  const state = useSearchParams().get('state')
  const client = useMemo(() => fixtureClient(state), [state])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const conversation = {
      id: 'dev-setup-sheet-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId: PROJECT_ID,
      title: '',
      messages: [],
      createdAt: new Date('2026-12-01'),
      updatedAt: new Date('2026-12-01'),
    }
    useChatStore.setState({
      projectId: PROJECT_ID,
      conversations: [conversation],
      currentConversation: conversation,
      hasHydrated: true,
    })
    setReady(true)
  }, [])

  return (
    <AppConfigProvider config={config}>
      <DevRailChats pathname={PATHNAME}>
        <div
          className="bg-background text-foreground flex h-dvh flex-col overflow-hidden md:flex-row"
          data-testid="project-setup-sheet-preview"
        >
          <div className="contents">
            <AppSidebar
              projectId={PROJECT_ID}
              projects={PROJECTS}
              pathname={PATHNAME}
              user={{ name: 'Anna Berger', email: 'anna.berger@example.at' }}
              organizationName="Musterarchitektur ZT GmbH"
              authRequired={false}
              canAccessInbox
            />
          </div>
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden [container-type:size]">
            <FloatingThread ready={ready} composer={<InputArea isAuthenticated connectionMode="sse" />} />
          </main>
          <ProjectSetupWindow
            projectId={PROJECT_ID}
            projectName={PROJECT_NAME}
            collectionName={`project-${PROJECT_ID}`}
            projectClosed={false}
            setupOpen
            client={client}
          />
        </div>
      </DevRailChats>
    </AppConfigProvider>
  )
}
