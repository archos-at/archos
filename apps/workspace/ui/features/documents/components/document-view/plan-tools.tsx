'use client'

import type { JSX } from 'react'
import { MessageSquarePlus, MessageSquareText, Ruler, SquareDashed, type LucideIcon } from 'lucide-react'
import { ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { PlanTool } from './use-plan-marks'

const WORDS: ReadonlyArray<{ tool: PlanTool; copy: 'measure' | 'room' | 'annotate' | 'ask'; icon: LucideIcon; testId: string; attr: string }> = [
  { tool: 'measure', copy: 'measure', icon: Ruler, testId: 'plan-tool-measure', attr: 'drawing-measure-open' },
  { tool: 'room', copy: 'room', icon: SquareDashed, testId: 'plan-tool-room', attr: 'drawing-room-open' },
  { tool: 'point', copy: 'annotate', icon: MessageSquarePlus, testId: 'inline-annotate', attr: 'inline-annotate' },
  { tool: 'ask', copy: 'ask', icon: MessageSquareText, testId: 'plan-tool-ask', attr: 'plan-tool-ask' },
]

export function PlanTools({
  offered,
  inHand,
  onArm,
}: {
  offered: ReadonlySet<PlanTool>
  inHand: PlanTool | null
  onArm: (tool: PlanTool) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const words = WORDS.filter(({ tool }) => offered.has(tool))
  if (words.length === 0) return null
  return (
    <div role="group" aria-label={t('preview.drawingTools.label')} data-testid="plan-tools" className="flex items-center">
      {words.map(({ tool, copy, icon: Icon, testId, attr }) => (
        <Tooltip key={tool}>
          <TooltipTrigger asChild>
            <ToolbarTextButton
              aria-pressed={inHand === tool}
              className={cn('text-foreground gap-1 px-2 [&_svg]:size-3.5', inHand === tool && 'bg-accent')}
              data-testid={testId}
              data-attr={attr}
              onClick={() => onArm(tool)}
            >
              <Icon aria-hidden />
              {t(`preview.drawingTools.${copy}`)}
            </ToolbarTextButton>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-56">
            {t(`preview.drawingTools.hint.${copy}`)}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}
