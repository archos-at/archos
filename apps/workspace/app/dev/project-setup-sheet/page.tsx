'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { use, useEffect, useMemo, useState } from 'react'
import { AppSidebar } from '@/components/shell/app-sidebar'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { InputArea } from '@/features/layout/components'
import { useChatStore } from '@/features/chat/store'
import { ProjectSetupSheet } from '@/features/project-intake/components/setup-sheet'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { INTAKE_READING, INTAKE_WAITING } from '../_fixtures/project-intake'
import { QUESTIONS_READY } from '../_fixtures/project-setup-questions'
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
const VIEW: IntakeView = { ...QUESTIONS_READY, projectId: PROJECT_ID, setupStep: 'questions' }
const config: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }

const READING_POLLS = 3

/** `?scene=new`: a project just created. `?scene=reading`: a reading that ends after a few polls. */
function sceneViews(scene: string | undefined): () => IntakeView {
  if (scene === 'new') return () => ({ ...INTAKE_WAITING, projectId: PROJECT_ID })
  if (scene !== 'reading') return () => VIEW
  let polls = 0
  return () => {
    polls += 1
    return { ...(polls > READING_POLLS ? QUESTIONS_READY : INTAKE_READING), projectId: PROJECT_ID, setupStep: 'reading' }
  }
}

function fixtureClient(scene: string | undefined): ProjectIntakeClient {
  const next = sceneViews(scene)
  const refused = (): Promise<never> => Promise.reject(new Error('the preview keeps the fixture'))
  return {
    get: async () => next(),
    start: refused,
    decide: refused,
    changeBuilding: refused,
    complete: refused,
    saveStep: async (_projectId, step) => step,
  }
}

export default function ProjectSetupSheetPreview({
  searchParams,
}: {
  searchParams: Promise<{ scene?: string }>
}): JSX.Element {
  const { scene } = use(searchParams)
  const client = useMemo(() => fixtureClient(scene), [scene])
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
              canViewOrganization
              canAccessInbox
            />
          </div>
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden [container-type:size]">
            <FloatingThread ready={ready} composer={<InputArea isAuthenticated connectionMode="sse" />} />
          </main>
          <ProjectSetupSheet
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
