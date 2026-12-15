'use client'

import { Fragment, useId, useState, type JSX, type ReactNode } from 'react'
import { MessageSquarePlus, MessageSquareText, Ruler, type LucideIcon } from 'lucide-react'
import { FloatingNote, TOOLBAR_WORD, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { PlanTool } from './use-plan-marks'

type BarTool = Exclude<PlanTool, 'room'>
/** What a tool in hand waits for: its first place, or on a page with no scale the scale, set by the reader or by someone who may. */
export type ArmedWait = PlanTool | 'chain' | 'sheet' | 'setScale' | 'noScale'

const WORDS: ReadonlyArray<{ tool: BarTool; copy: 'measure' | 'annotate' | 'ask'; icon: LucideIcon; testId: string; attr: string }> = [
  { tool: 'measure', copy: 'measure', icon: Ruler, testId: 'plan-tool-measure', attr: 'drawing-measure-open' },
  { tool: 'point', copy: 'annotate', icon: MessageSquarePlus, testId: 'inline-annotate', attr: 'inline-annotate' },
  { tool: 'ask', copy: 'ask', icon: MessageSquareText, testId: 'plan-tool-ask', attr: 'plan-tool-ask' },
]

const ARMED =
  'bg-primary text-primary-foreground hover:bg-interaction-primary-hover hover:text-primary-foreground contrast-more:text-primary-foreground'

export const offersWords = (offered: ReadonlySet<PlanTool>): boolean => WORDS.some(({ tool }) => offered.has(tool))

const pressedBy = (tool: BarTool, inHand: PlanTool | null): boolean =>
  tool === 'measure' ? inHand === 'measure' || inHand === 'room' : inHand === tool

export function PlanTools({
  offered,
  inHand,
  onArm,
  refused = {},
  help = {},
}: {
  offered: ReadonlySet<PlanTool>
  inHand: PlanTool | null
  onArm: (tool: PlanTool) => void
  refused?: Partial<Record<BarTool, string>>
  help?: Partial<Record<BarTool, ReactNode>>
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const words = WORDS.filter(({ tool }) => offered.has(tool))
  if (words.length === 0) return null
  return (
    <div role="group" aria-label={t('preview.drawingTools.label')} data-testid="plan-tools" className="flex items-center">
      {words.map(({ tool, copy, icon: Icon, testId, attr }) => {
        const reason = refused[tool]
        const word = (
          <>
            <Icon aria-hidden />
            {t(`preview.drawingTools.${copy}`)}
          </>
        )
        return reason ? (
          <RefusedWord key={tool} reason={reason} testId={testId}>
            {word}
          </RefusedWord>
        ) : (
          <Fragment key={tool}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ToolbarTextButton
                  aria-pressed={pressedBy(tool, inHand)}
                  className={cn('text-foreground', TOOLBAR_WORD, pressedBy(tool, inHand) && ARMED)}
                  data-testid={testId}
                  data-attr={attr}
                  onClick={() => onArm(tool)}
                >
                  {word}
                </ToolbarTextButton>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-56">
                {t(`preview.drawingTools.hint.${copy}`)}
              </TooltipContent>
            </Tooltip>
            {pressedBy(tool, inHand) && help[tool]}
          </Fragment>
        )
      })}
    </div>
  )
}

function RefusedWord({ reason, testId, children }: { reason: string; testId: string; children: JSX.Element }): JSX.Element {
  const [told, setTold] = useState(false)
  const why = useId()
  return (
    <>
      <Tooltip open={told} onOpenChange={setTold}>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            aria-disabled="true"
            aria-describedby={why}
            className={cn('text-muted-foreground', TOOLBAR_WORD)}
            data-testid={testId}
            data-refused=""
            onClick={(event) => {
              event.preventDefault()
              setTold(true)
            }}
          >
            {children}
          </ToolbarTextButton>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-56" data-testid={`${testId}-refused`}>
          {reason}
        </TooltipContent>
      </Tooltip>
      <span id={why} className="sr-only">
        {reason}
      </span>
    </>
  )
}

/** What the armed tool wants next, in one line over the words: a tap on touch, a click with a mouse; empty and unseen while nothing waits, so a screen reader hears each line. */
export function ArmedHint({ waiting, touch }: { waiting: ArmedWait | null; touch: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const line =
    waiting === null
      ? null
      : waiting === 'setScale' || waiting === 'noScale'
        ? t(`preview.drawingTools.armed.${waiting}`)
        : t(`preview.drawingTools.armed.${waiting}.${touch ? 'touch' : 'pointer'}`)
  return (
    <FloatingNote
      role="status"
      data-testid="plan-tool-armed"
      data-tool={waiting ?? undefined}
      className="text-foreground pointer-events-none empty:sr-only"
    >
      {line}
    </FloatingNote>
  )
}
