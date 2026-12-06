'use client'

import type { JSX } from 'react'
import { Hash, Ruler, SquareDashed, type LucideIcon } from 'lucide-react'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentReview } from '../hooks/use-document-review'
import type { TapeMode } from '../hooks/use-sheet-tape'

export type DrawingTool = 'measure' | 'room' | 'count'

const DRAWING_TOOLS: ReadonlyArray<{ tool: DrawingTool; mode: TapeMode; icon: LucideIcon }> = [
  { tool: 'measure', mode: 'distance', icon: Ruler },
  { tool: 'room', mode: 'room', icon: SquareDashed },
  { tool: 'count', mode: 'count', icon: Hash },
]

export const drawingToolsOffered = (review: Pick<DocumentReview, 'load' | 'tape'>): boolean =>
  review.load === 'ready' && review.tape.available

export function DrawingTools({ onOpen }: { onOpen: (mode: TapeMode) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <FloatingToolbar
      role="toolbar"
      aria-label={t('preview.drawingTools.label')}
      data-testid="drawing-tools"
      className="pointer-events-auto max-w-full"
    >
      {DRAWING_TOOLS.map(({ tool, mode, icon: Icon }) => (
        <Tooltip key={tool}>
          <TooltipTrigger asChild>
            <ToolbarTextButton
              className="text-foreground gap-1 px-2 [&_svg]:size-3.5"
              data-testid={`drawing-tool-${tool}`}
              data-attr={`drawing-${tool}-open`}
              aria-description={t(`preview.drawingTools.hint.${tool}`)}
              onClick={() => onOpen(mode)}
            >
              <Icon aria-hidden />
              {t(`preview.drawingTools.${tool}`)}
            </ToolbarTextButton>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-56">
            {t(`preview.drawingTools.hint.${tool}`)}
          </TooltipContent>
        </Tooltip>
      ))}
    </FloatingToolbar>
  )
}
