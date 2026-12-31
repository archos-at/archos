'use client'

import { useRef, type KeyboardEvent } from 'react'
import { MapPin } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { ReceiptGlyph } from '@/components/motion/swap'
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

/** What the person has done about a change. It outlives the buttons, which go when another change is opened. */
export interface ChangeNote {
  body: string | null
  step: 'open' | 'saving' | 'kept' | 'failed'
  isAsked: boolean
}
export const NOTHING_NOTED: ChangeNote = { body: null, step: 'open', isAsked: false }

interface ChangeActionsProps {
  note: ChangeNote
  onNote: (part: Partial<ChangeNote>) => void
  app: HostApp
  change: CompareRegion
  number: number
  documentId: string
  page: number
  name: string
}

/** What the person does about a change: ask what it affects, or keep it as an open point on the newer sheet. */
export function ChangeActions({ note: { body, step, isAsked }, onNote, app, change, number, documentId, page, name }: ChangeActionsProps) {
  const t = useTranslations(mcpAppsCopy)
  const presses = usePresses()
  const note = useRef<HTMLDivElement>(null)
  const backToChange = () => note.current?.closest('li')?.querySelector('button')?.focus({ preventScroll: true })

  const keep = async () => {
    const words = body?.trim()
    if (!words) return
    onNote({ step: 'saving' })
    try {
      const { x, y, w, h } = change
      await callTool(app, PLAN_COMPARE_TOOLS.point, { documentId, page, shape: 'region', x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y), body: words, proposed: false })
      backToChange()
      onNote({ step: 'kept', body: null })
      void tellAssistant(app, `The person kept change ${number} on page ${page} of "${name}" as an open point: "${words}"`)
    } catch {
      onNote({ step: 'failed' })
    }
  }

  const cancel = () => {
    backToChange()
    onNote({ body: null, step: 'open' })
  }
  const leave = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    cancel()
  }

  if (body !== null) {
    return (
      <div ref={note} className="flex flex-col gap-2 p-2">
        <Textarea autoFocus rows={2} value={body} onFocus={({ currentTarget }) => currentTarget.setSelectionRange(currentTarget.value.length, currentTarget.value.length)} onKeyDown={leave} onChange={(event) => onNote({ body: event.target.value })} aria-label={t('planCompare.keepLabel')} maxLength={2000} data-testid="plan-compare-point-body" />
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
          <Button type="button" variant="ghost" size="sm" data-testid="plan-compare-point-cancel" onClick={cancel}>
            {t('planCompare.keepCancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2 p-2">
      <AskAbout app={app} asked={isAsked} onAsked={() => onNote({ isAsked: true })} question={t('planCompare.askAbout', { number, name, page, label: change.label })} />
      {presses && (
        <Button variant="secondary" size="sm" data-testid="plan-compare-point" disabled={step === 'kept'} onClick={() => onNote({ body: change.label })}>
          <ReceiptGlyph done={step === 'kept'}>
            <MapPin aria-hidden />
          </ReceiptGlyph>
          {t(step === 'kept' ? 'planCompare.kept' : 'planCompare.keep')}
        </Button>
      )}
    </div>
  )
}
