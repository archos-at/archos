'use client'

import type { JSX } from 'react'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

import { storeyKey } from '../lib/model-index'
import type { StageLevel } from '../lib/stage-model'

const STOREY_WORD = 'h-7 w-full justify-start px-2 text-xs pointer-coarse:h-11'
const SHOWN = 'bg-accent text-foreground'

/** The building's storeys at the left edge of the stage, top floor first: one click shows that storey alone, „Alle“ the whole building. */
export function ModelStoreys({
  levels,
  storey,
  onSelect,
  label,
  allLabel,
  disabled,
}: {
  levels: readonly StageLevel[]
  storey: string | null
  onSelect: (storey: string | null) => void
  label: string
  allLabel: string
  disabled: boolean
}): JSX.Element | null {
  if (levels.length < 2) return null
  const shown = storey === null ? null : storeyKey(storey)
  return (
    <FloatingToolbar
      orientation="vertical"
      aria-label={label}
      data-testid="model-storeys"
      className="pointer-events-auto max-h-full w-32 gap-0.5 overflow-y-auto p-1"
    >
      {levels.map((level) => {
        const pressed = shown === storeyKey(level.name)
        return (
          <ToolbarTextButton
            key={level.name}
            aria-pressed={pressed}
            disabled={disabled}
            title={level.name}
            className={cn('text-muted-foreground', STOREY_WORD, pressed && SHOWN)}
            data-attr="model-storey"
            onClick={() => onSelect(pressed ? null : level.name)}
          >
            <span className="truncate">{level.name}</span>
          </ToolbarTextButton>
        )
      })}
      <ToolbarTextButton
        aria-pressed={shown === null}
        disabled={disabled}
        className={cn('text-muted-foreground border-border mt-0.5 border-t', STOREY_WORD, shown === null && SHOWN)}
        data-attr="model-storey-all"
        onClick={() => onSelect(null)}
      >
        {allLabel}
      </ToolbarTextButton>
    </FloatingToolbar>
  )
}
