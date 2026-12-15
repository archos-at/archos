'use client'

import { useId, useState, type JSX, type ReactNode } from 'react'
import { MessageSquarePlus, Ruler, Sparkles, type LucideIcon } from 'lucide-react'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { holds, type FileTool, type FileViewState } from '../../lib/file-view-machine'

type BarTool = Exclude<FileTool, 'room' | 'region'>

const WORDS: ReadonlyArray<{ tool: BarTool; copy: 'measure' | 'annotate' | 'ask'; icon: LucideIcon; testId: string; attr: string }> = [
  { tool: 'measure', copy: 'measure', icon: Ruler, testId: 'plan-tool-measure', attr: 'drawing-measure-open' },
  { tool: 'point', copy: 'annotate', icon: MessageSquarePlus, testId: 'inline-annotate', attr: 'inline-annotate' },
  { tool: 'ask', copy: 'ask', icon: Sparkles, testId: 'plan-tool-ask', attr: 'plan-tool-ask' },
]

const ARMED =
  'bg-primary text-primary-foreground hover:bg-interaction-primary-hover hover:text-primary-foreground contrast-more:text-primary-foreground'
const RAIL_TOOL = 'size-10 p-0 [&_svg]:size-5 pointer-coarse:size-11'

export const offersWords = (offered: ReadonlySet<FileTool>): boolean => WORDS.some(({ tool }) => offered.has(tool))

/** The plan's tools, square glyphs in a rail at the right edge of the stage, each named in its tooltip; the armed one's „?“ stands beside it. */
export function PlanTools({
  offered,
  view,
  onArm,
  refused = {},
  help = {},
}: {
  offered: ReadonlySet<FileTool>
  view: FileViewState
  onArm: (tool: FileTool) => void
  refused?: Partial<Record<BarTool, string>>
  help?: Partial<Record<BarTool, ReactNode>>
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const words = WORDS.filter(({ tool }) => offered.has(tool))
  if (words.length === 0) return null
  return (
    <FloatingToolbar
      orientation="vertical"
      aria-label={t('preview.drawingTools.label')}
      data-testid="plan-tools"
      className="pointer-events-auto gap-1 p-1"
    >
      {words.map(({ tool, copy, icon: Icon, testId, attr }) => {
        const reason = refused[tool]
        const name = t(`preview.drawingTools.${copy}`)
        return reason ? (
          <RefusedWord key={tool} name={name} reason={reason} testId={testId}>
            <Icon aria-hidden />
          </RefusedWord>
        ) : (
          <div key={tool} className="relative flex w-full">
            <Tooltip>
              <TooltipTrigger asChild>
                <ToolbarTextButton
                  aria-label={name}
                  aria-pressed={holds(view, tool)}
                  className={cn('text-foreground', RAIL_TOOL, holds(view, tool) && ARMED)}
                  data-testid={testId}
                  data-attr={attr}
                  onClick={() => onArm(tool)}
                >
                  <Icon aria-hidden />
                </ToolbarTextButton>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-56">
                <span className="block font-medium">{name}</span>
                <span className="text-background/75 block font-normal">{t(`preview.drawingTools.hint.${copy}`)}</span>
              </TooltipContent>
            </Tooltip>
            {holds(view, tool) && help[tool] && (
              <span className="absolute top-1/2 right-full mr-2 flex -translate-y-1/2">{help[tool]}</span>
            )}
          </div>
        )
      })}
    </FloatingToolbar>
  )
}

function RefusedWord({ name, reason, testId, children }: { name: string; reason: string; testId: string; children: JSX.Element }): JSX.Element {
  const [told, setTold] = useState(false)
  const why = useId()
  return (
    <>
      <Tooltip open={told} onOpenChange={setTold}>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            aria-label={name}
            aria-disabled="true"
            aria-describedby={why}
            className={cn('text-muted-foreground', RAIL_TOOL)}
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
        <TooltipContent side="left" className="max-w-56" data-testid={`${testId}-refused`}>
          {reason}
        </TooltipContent>
      </Tooltip>
      <span id={why} className="sr-only">
        {reason}
      </span>
    </>
  )
}
