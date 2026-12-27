'use client'

import type { ReactNode } from 'react'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { InputArea } from '@/features/layout/components'
import { ChatArrivalProvider, type ChatArrival } from '@/features/layout/hooks/use-thread-phase'
import { FloatingThread } from '../_fixtures/floating-thread'

const config: AppConfig = {
  authRequired: false,
  fileUpload: getFileUploadConfigFromEnv(),
}

export function ChatFirstPaintPreview({ arrival }: { arrival: ChatArrival }): ReactNode {
  return (
    <AppConfigProvider config={config}>
      <ChatArrivalProvider value={arrival}>
        <main className="bg-background flex h-dvh flex-col">
          <FloatingThread composer={<InputArea isAuthenticated connectionMode="sse" />} />
        </main>
      </ChatArrivalProvider>
    </AppConfigProvider>
  )
}
