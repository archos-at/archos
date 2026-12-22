'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AppSidebar } from '@/components/shell/app-sidebar'
import { SETUP_PARAM } from '@/components/shell/setup-address'
import { CreateProjectDialog } from '@/components/projects/create-project-dialog'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { InputArea } from '@/features/layout/components'
import { useChatStore } from '@/features/chat/store'
import { ProjectSetupSheet } from '@/features/project-intake/components/setup-sheet'
import { installConnectionHealthFake } from '../_fixtures/connection-health'
import { FloatingThread } from '../_fixtures/floating-thread'
import { installInboxBadgeFake } from '../_fixtures/inbox-badge'
import { DevRailChats } from '../_fixtures/rail-chats'
import { installSetupWalk, type SetupWalk } from '../_fixtures/setup-walk'

installInboxBadgeFake(0)
installConnectionHealthFake()

const PROJECT_ID = 'p-1'
const PROJECT_NAME = 'Aufstockung Lacknergasse'
const CHAT = `/app/projects/${PROJECT_ID}/chat`
const DESCRIPTION = 'Aufstockung eines Gründerzeithauses um zwei Geschoße, Dachgeschoßausbau mit 6 Wohnungen.'
const config: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }

/** The whole setup to click through, from „Projekt erstellen“ to the finished profile, without a server. */
export default function ProjectSetupWalkPreview(): JSX.Element | null {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const [walk, setWalk] = useState<SetupWalk | null>(null)
  const [created, setCreated] = useState(false)
  const installed = useRef(false)

  useEffect(() => {
    if (installed.current) return
    installed.current = true
    const conversation = {
      id: 'dev-setup-walk-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId: PROJECT_ID,
      title: '',
      messages: [],
      createdAt: new Date('2026-12-01'),
      updatedAt: new Date('2026-12-01'),
    }
    useChatStore.setState({ projectId: PROJECT_ID, conversations: [conversation], currentConversation: conversation, hasHydrated: true })
    setWalk(installSetupWalk(PROJECT_ID))
  }, [])

  useEffect(() => {
    if (created) return
    const create = (event: SubmitEvent): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
      setCreated(true)
      router.replace(`${pathname}?${SETUP_PARAM}=resume`)
    }
    window.addEventListener('submit', create, { capture: true })
    return () => window.removeEventListener('submit', create, { capture: true })
  }, [created, pathname, router])

  useEffect(() => {
    const stay = (event: globalThis.MouseEvent): void => {
      const target = event.target as HTMLElement
      const inToast = target.closest('[data-attr="setup-toast-primary"]') !== null
      const link = inToast
        ? document.querySelector<HTMLAnchorElement>('[data-testid="setup-rail-entry"] a, [data-testid="setup-resume-card"] a')
        : target.closest<HTMLAnchorElement>(`a[href^="${CHAT}"]`)
      if (!link) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (inToast) toast.dismiss()
      router.push(`${pathname}${new URL(link.href).search}`)
    }
    window.addEventListener('click', stay, { capture: true })
    return () => window.removeEventListener('click', stay, { capture: true })
  }, [pathname, router])

  if (!walk) return null
  return (
    <AppConfigProvider config={config}>
      <DevRailChats pathname={CHAT}>
        <div
          className="bg-background text-foreground flex h-dvh flex-col overflow-hidden md:flex-row"
          data-testid="project-setup-walk"
        >
          <div className="contents">
            <AppSidebar
              projectId={PROJECT_ID}
              projects={[{ id: PROJECT_ID, name: PROJECT_NAME }]}
              pathname={CHAT}
              user={{ name: 'Martina Kogler', email: 'm.kogler@example.at' }}
              organizationName="Musterarchitektur ZT GmbH"
              authRequired={false}
              canViewOrganization
              canAccessInbox
            />
          </div>
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden [container-type:size]">
            <FloatingThread ready composer={<InputArea isAuthenticated connectionMode="sse" />} />
          </main>
          {created ? (
            <ProjectSetupSheet
              projectId={PROJECT_ID}
              projectName={PROJECT_NAME}
              collectionName={`project-${PROJECT_ID}`}
              projectClosed={false}
              setupOpen
              client={walk.client}
            />
          ) : (
            <div className="absolute right-4 top-4">
              <CreateProjectDialog defaultOpen initial={{ name: PROJECT_NAME, address: 'Lacknergasse 12, 1170 Wien', description: DESCRIPTION }} />
            </div>
          )}
        </div>
      </DevRailChats>
    </AppConfigProvider>
  )
}
