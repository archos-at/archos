'use client'

import { useId, useState, type JSX } from 'react'
import { MessageSquarePlus, MessageSquareText, Ruler, type LucideIcon } from 'lucide-react'
import { FloatingNote, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { PlanTool } from './use-plan-marks'

type BarTool = Exclude<PlanTool, 'room'>

const WORDS: ReadonlyArray<{ tool: BarTool; copy: 'measure' | 'annotate' | 'ask'; icon: LucideIcon; testId: string; attr: string }> = [
  { tool: 'measure', copy: 'measure', icon: Ruler, testId: 'plan-tool-measure', attr: 'drawing-measure-open' },
  { tool: 'point', copy: 'annotate', icon: MessageSquarePlus, testId: 'inline-annotate', attr: 'inline-annotate' },
  { tool: 'ask', copy: 'ask', icon: MessageSquareText, testId: 'plan-tool-ask', attr: 'plan-tool-ask' },
]

const WORD = 'gap-1 px-2 [&_svg]:size-3.5 @max-[19rem]:[&_svg]:hidden'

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
}: {
  offered: ReadonlySet<PlanTool>
  inHand: PlanTool | null
  onArm: (tool: PlanTool) => void
  refused?: Partial<Record<BarTool, string>>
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
          <Tooltip key={tool}>
            <TooltipTrigger asChild>
              <ToolbarTextButton
                aria-pressed={pressedBy(tool, inHand)}
                className={cn('text-foreground', WORD, pressedBy(tool, inHand) && ARMED)}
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
            className={cn('text-muted-foreground', WORD)}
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

/** What the armed tool wants next, in one line over the words: a tap on touch, a click with a mouse. */
export function ArmedHint({ tool, touch }: { tool: PlanTool; touch: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <FloatingNote role="status" data-testid="plan-tool-armed" data-tool={tool} className="text-foreground pointer-events-none">
      {t(`preview.drawingTools.armed.${tool}.${touch ? 'touch' : 'pointer'}`)}
    </FloatingNote>
  )
}
