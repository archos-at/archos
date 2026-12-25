'use client'

import { useState } from 'react'
import { Check, MapPin } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { AskAbout } from '../host/ask-about'
import { callTool, tellAssistant } from '../host/call-tool'
import type { HostApp } from '../host/host-app'
import { usePresses } from '../host/presses'
import { PLAN_COMPARE_TOOLS } from './tool-names'

interface ChangeActionsProps {
  app: HostApp
  change: CompareRegion
  number: number
  documentId: string
  page: number
  name: string
}

/** What the person does about a change: ask what it affects, or keep it as an open point on the newer sheet. */
export function ChangeActions({ app, change, number, documentId, page, name }: ChangeActionsProps) {
  const t = useTranslations(mcpAppsCopy)
  const presses = usePresses()
  const [body, setBody] = useState<string | null>(null)
  const [step, setStep] = useState<'open' | 'saving' | 'kept' | 'failed'>('open')

  const keep = async () => {
    const words = body?.trim()
    if (!words) return
    setStep('saving')
    try {
      const { x, y, w, h } = change
      await callTool(app, PLAN_COMPARE_TOOLS.point, { documentId, page, shape: 'region', x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y), body: words, proposed: false })
      setStep('kept')
      setBody(null)
      void tellAssistant(app, `The person kept change ${number} on page ${page} of "${name}" as an open point: "${words}"`)
    } catch {
      setStep('failed')
    }
  }

  if (body !== null) {
    return (
      <div className="flex flex-col gap-2 p-2">
        <Textarea autoFocus rows={2} value={body} onChange={(event) => setBody(event.target.value)} aria-label={t('planCompare.keepLabel')} maxLength={2000} data-testid="plan-compare-point-body" />
        <Arrival>
          {step === 'failed' && (
            <p role="alert" className="text-error text-sm">
              {t('planCompare.keepFailed')}
            </p>
          )}
        </Arrival>
        <div className="flex gap-2">
          <Button type="button" size="sm" data-testid="plan-compare-point-save" disabled={step === 'saving' || body.trim() === ''} onClick={() => void keep()}>
            {t('planCompare.keepSave')}
          </Button>
          <Button type="button" variant="ghost" size="sm" data-testid="plan-compare-point-cancel" onClick={() => setBody(null)}>
            {t('planCompare.keepCancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2 p-2">
      <AskAbout app={app} question={t('planCompare.askAbout', { number, name, page, label: change.label })} />
      {presses && (
        <Button variant="secondary" size="sm" data-testid="plan-compare-point" disabled={step === 'kept'} onClick={() => setBody(change.label)}>
          {step === 'kept' ? <Check aria-hidden /> : <MapPin aria-hidden />}
          {t(step === 'kept' ? 'planCompare.kept' : 'planCompare.keep')}
        </Button>
      )}
    </div>
  )
}
