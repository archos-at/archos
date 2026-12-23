'use client'

import type { JSX } from 'react'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

import { storeyKey } from '../lib/model-index'
import { formatLevelElevation, type StageLevel } from '../lib/stage-model'

const STOREY_WORD = 'h-auto min-h-7 w-full justify-between gap-2 px-2 py-1 text-xs whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11'
const SHOWN = 'bg-accent text-foreground'

/** A plan always shows one storey, so „Alle“ stands only in 3D. */
export function ModelStoreys({
  levels,
  storey,
  onSelect,
  label,
  allLabel,
  disabled,
  locale,
  plan,
  cut,
}: {
  levels: readonly StageLevel[]
  storey: string | null
  onSelect: (storey: string | null) => void
  label: string
  allLabel: string
  disabled: boolean
  locale: string
  plan: boolean
  cut: string | null
}): JSX.Element | null {
  if (levels.length < 2) return null
  const shown = storey === null ? null : storeyKey(storey)
  return (
    <FloatingToolbar
      orientation="vertical"
      aria-label={label}
      data-testid="model-storeys"
      className="pointer-events-auto max-h-full w-40 gap-0.5 overflow-y-auto p-1"
    >
      {levels.map((level) => {
        const pressed = shown === storeyKey(level.name)
        return (
          <ToolbarTextButton
            key={level.name}
            aria-pressed={pressed}
            disabled={disabled || (plan && level.elevation === null)}
            className={cn('text-muted-foreground', STOREY_WORD, pressed && SHOWN)}
            data-attr="model-storey"
            onClick={() => onSelect(pressed && !plan ? null : level.name)}
          >
            <span className="min-w-0 text-left [overflow-wrap:anywhere]">{level.name}</span>
            {level.elevation !== null && (
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {formatLevelElevation(level.elevation, locale)}
              </span>
            )}
          </ToolbarTextButton>
        )
      })}
      {cut !== null && (
        <span data-testid="model-storey-cut" className="text-muted-foreground border-border mt-0.5 border-t px-2 py-1.5 text-xs tabular-nums">
          {cut}
        </span>
      )}
      {!plan && (
      <ToolbarTextButton
        aria-pressed={shown === null}
        disabled={disabled}
        className={cn('text-muted-foreground border-border mt-0.5 border-t', STOREY_WORD, shown === null && SHOWN)}
        data-attr="model-storey-all"
        onClick={() => onSelect(null)}
      >
        {allLabel}
      </ToolbarTextButton>
      )}
    </FloatingToolbar>
  )
}
