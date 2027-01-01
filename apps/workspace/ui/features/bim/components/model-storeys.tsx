'use client'

import type { JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

import { storeyKey } from '../lib/model-index'
import { formatLevelElevation, type StageLevel } from '../lib/stage-model'

const STOREY_WORD = 'h-auto min-h-7 w-full justify-between gap-2 px-2 py-1 text-xs whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11'
const SHOWN = 'bg-accent text-foreground'

interface StoreyChoice {
  levels: readonly StageLevel[]
  storey: string | null
  onSelect: (storey: string | null) => void
  label: string
  allLabel: string
  disabled: boolean
  locale: string
  plan: boolean
}

/** A plan always shows one storey, so „Alle“ stands only in 3D. */
export function ModelStoreys({ levels, storey, onSelect, label, allLabel, disabled, locale, plan }: StoreyChoice): JSX.Element | null {
  if (levels.length < 2) return null
  const shown = storey === null ? null : storeyKey(storey)
  return (
    <FloatingToolbar
      orientation="vertical"
      aria-label={label}
      data-testid="model-storeys"
      className="pointer-events-auto max-h-full w-max max-w-64 min-w-40 gap-0.5 overflow-y-auto p-1"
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
            <span className="min-w-0 text-left hyphens-auto break-words">{level.name}</span>
            {level.elevation !== null && (
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {formatLevelElevation(level.elevation, locale)}
              </span>
            )}
          </ToolbarTextButton>
        )
      })}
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

/** On a phone the storeys are one control that names the storey shown and opens the list. */
export function ModelStoreyMenu({ levels, storey, onSelect, label, allLabel, disabled, locale, plan }: StoreyChoice): JSX.Element | null {
  if (levels.length < 2) return null
  const shown = storey === null ? '' : storeyKey(storey)
  const levelOf = (key: string): string | null => levels.find((level) => storeyKey(level.name) === key)?.name ?? null
  const current = levelOf(shown) ?? allLabel
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={`${label}: ${current}`}
          data-testid="model-storey-menu"
          data-attr="model-storey-menu"
          className="bg-popover ring-border h-auto max-w-44 gap-1 self-stretch px-3 text-xs shadow-sm ring-1 pointer-coarse:h-auto"
        >
          <span className="truncate">{current}</span>
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-label={label}>
        <DropdownMenuRadioGroup value={shown} onValueChange={(next) => next !== shown && onSelect(levelOf(next))}>
          {levels.map((level) => (
            <DropdownMenuRadioItem
              key={level.name}
              value={storeyKey(level.name)}
              disabled={plan && level.elevation === null}
              data-attr="model-storey"
            >
              <span className="min-w-0 flex-1 break-words">{level.name}</span>
              {level.elevation !== null && (
                <span className="text-muted-foreground shrink-0 tabular-nums">{formatLevelElevation(level.elevation, locale)}</span>
              )}
            </DropdownMenuRadioItem>
          ))}
          {!plan && (
            <DropdownMenuRadioItem value="" data-attr="model-storey-all">
              {allLabel}
            </DropdownMenuRadioItem>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
