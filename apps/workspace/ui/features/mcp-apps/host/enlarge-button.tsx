'use client'

import { Maximize2, Minimize2 } from 'lucide-react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { HostApp } from './host-app'

/** Fills the window with the view and back. A host that has no such mode shows no button. */
export function EnlargeButton({ app, hostContext }: { app: HostApp; hostContext: McpUiHostContext | undefined }) {
  const t = useTranslations(mcpAppsCopy)
  const fullscreen = hostContext?.displayMode === 'fullscreen'
  if (!hostContext?.availableDisplayModes?.includes('fullscreen')) return null
  return (
    <Button
      variant="ghost"
      size="icon"
      data-testid="sheet-enlarge"
      aria-label={t(fullscreen ? 'sheet.smaller' : 'sheet.larger')}
      onClick={() => void app.requestDisplayMode({ mode: fullscreen ? 'inline' : 'fullscreen' })}
    >
      {fullscreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
    </Button>
  )
}
