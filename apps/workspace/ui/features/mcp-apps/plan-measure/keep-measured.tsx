'use client'

import { useState } from 'react'
import { Check, MapPin } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { callTool, tellAssistant, ToolRefusal } from '../host/call-tool'
import type { HostApp } from '../host/host-app'
import { usePresses } from '../host/presses'

type Refused = 'changed' | 'forbidden' | 'failed'
const REFUSED: Readonly<Record<number, Refused>> = { 409: 'changed', 403: 'forbidden' }

interface KeepProps {
  app: HostApp
  tool: Extract<AppToolName, `plan-measure-keep${string}`>
  args: Record<string, unknown>
  label: string
  /** What the person now has on the plan, and what the assistant is told. */
  kept: (answer: CallToolResult) => { shown: string; told: string }
}

/** Puts what was measured on the plan. The server measures again, so the number kept is never one sent from here. */
export function KeepMeasured({ app, tool, args, label, kept }: KeepProps) {
  const t = useTranslations(mcpAppsCopy)
  const presses = usePresses()
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [refused, setRefused] = useState<Refused | null>(null)

  const keep = async () => {
    setSaving(true)
    setRefused(null)
    try {
      const { shown, told } = kept(await callTool(app, tool, args))
      setDone(shown)
      void tellAssistant(app, told)
    } catch (error) {
      setRefused((error instanceof ToolRefusal && REFUSED[error.status]) || 'failed')
    } finally {
      setSaving(false)
    }
  }

  if (!presses) return null
  if (done) {
    return (
      <p role="status" className="animate-arrive flex items-center gap-2 text-sm" data-testid="measured-kept">
        <Check aria-hidden className="text-success size-4" />
        {done}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Button variant="secondary" size="sm" className="self-start" data-testid="measured-keep" loading={saving} onClick={() => void keep()}>
        <MapPin aria-hidden />
        {label}
      </Button>
      <Arrival>
        {refused && (
          <p role="alert" className="text-destructive text-sm">
            {t(`planMeasure.refused.${refused}`)}
          </p>
        )}
      </Arrival>
    </div>
  )
}
