'use client'

import { createContext, useContext, useId, useState, type JSX, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

const RAIL_TOOL = 'size-10 p-0 [&_svg]:size-5 pointer-coarse:size-11'
const ARMED =
  'bg-primary text-primary-foreground hover:bg-interaction-primary-hover hover:text-primary-foreground contrast-more:text-primary-foreground'

type RailRun = 'column' | 'row'
const RunContext = createContext<RailRun>('column')

/** The tools of an open file: a plan's, a model's. A column at the right edge of its stage, or a row at its foot where the stage is too narrow to give up its edge. */
export function ToolbarRail({
  label,
  run = 'column',
  'data-testid': testId,
  children,
}: {
  label: string
  run?: RailRun
  'data-testid': string
  children: ReactNode
}): JSX.Element {
  return (
    <RunContext.Provider value={run}>
      <FloatingToolbar orientation={run === 'row' ? 'horizontal' : 'vertical'} aria-label={label} data-testid={testId} className="pointer-events-auto gap-1 p-1">
        {children}
      </FloatingToolbar>
    </RunContext.Provider>
  )
}

/** One tool of a rail: a square of its glyph, named with a hint in its tooltip; what the armed tool needs stands beside it. */
export function RailTool({
  label,
  hint,
  icon: Icon,
  armed = false,
  disabled = false,
  refused,
  beside = null,
  onClick,
  'data-testid': testId,
  'data-attr': attr,
}: {
  label: string
  hint: string
  icon: LucideIcon
  armed?: boolean
  disabled?: boolean
  refused?: string
  beside?: ReactNode
  onClick: () => void
  'data-testid': string
  'data-attr'?: string
}): JSX.Element {
  const inRow = useContext(RunContext) === 'row'
  if (refused) return <RefusedTool label={label} reason={refused} icon={Icon} data-testid={testId} />
  return (
    <div className={cn('relative flex', !inRow && 'w-full')}>
      <Tooltip>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            aria-label={label}
            aria-pressed={armed}
            disabled={disabled}
            className={cn('text-foreground', RAIL_TOOL, armed && ARMED)}
            data-testid={testId}
            data-attr={attr}
            onClick={onClick}
          >
            <Icon aria-hidden />
          </ToolbarTextButton>
        </TooltipTrigger>
        <TooltipContent side={inRow ? 'top' : 'left'} className="max-w-56">
          <span className="block font-medium">{label}</span>
          <span className="text-background/75 block font-normal">{hint}</span>
        </TooltipContent>
      </Tooltip>
      {beside && <span data-rail-beside className={cn('absolute flex', inRow ? 'bottom-full left-1/2 mb-3 -translate-x-1/2' : 'top-1/2 right-full mr-2 -translate-y-1/2')}>{beside}</span>}
    </div>
  )
}

function RefusedTool({
  label,
  reason,
  icon: Icon,
  'data-testid': testId,
}: {
  label: string
  reason: string
  icon: LucideIcon
  'data-testid': string
}): JSX.Element {
  const [told, setTold] = useState(false)
  const why = useId()
  return (
    <>
      <Tooltip open={told} onOpenChange={setTold}>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            aria-label={label}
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
            <Icon aria-hidden />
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
