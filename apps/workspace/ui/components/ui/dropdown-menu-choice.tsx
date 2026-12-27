'use client'

import * as React from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import type { LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

const MENU_ITEM = '[role^="menuitem"]:not([data-disabled])'
const STEP: Readonly<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }

export interface DropdownMenuChoiceOption<Value extends string> {
  value: Value
  label: string
  /** Stands for the word, which stays its name. */
  icon?: LucideIcon
}

export interface DropdownMenuChoiceProps<Value extends string> {
  icon: LucideIcon
  label: string
  value: Value
  options: readonly DropdownMenuChoiceOption<Value>[]
  onValueChange: (value: Value) => void
  className?: string
}

/** A setting of two or three values on one menu row: up and down pass it, left and right choose, the menu stays open. */
export function DropdownMenuChoice<Value extends string>({
  icon: Icon,
  label,
  value,
  options,
  onValueChange,
  className,
}: DropdownMenuChoiceProps<Value>): React.JSX.Element {
  const isPointerInside = React.useRef(false)
  const chosenAt = options.findIndex((option) => option.value === value)

  const enter = (event: React.FocusEvent<HTMLDivElement>): void => {
    const row = event.currentTarget
    if (isPointerInside.current || row.contains(event.relatedTarget)) return
    row.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')?.focus()
  }
  const step = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const by = STEP[event.key]
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    const row = event.currentTarget
    const isWithin = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    const items = [...(row.closest('[role="menu"]')?.querySelectorAll<HTMLElement>(MENU_ITEM) ?? [])]
    const reachable = items.filter((item) => row.contains(item) === isWithin || item === event.target)
    reachable[reachable.indexOf(event.target as HTMLElement) + by]?.focus()
  }

  return (
    <DropdownMenuPrimitive.RadioGroup
      data-slot="dropdown-menu-choice"
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as Value)}
      onFocus={enter}
      onKeyDownCapture={step}
      onPointerMoveCapture={() => {
        isPointerInside.current = true
      }}
      onPointerLeave={() => {
        isPointerInside.current = false
      }}
      className={cn('flex items-center gap-2 px-2.5 text-sm select-none phone:text-base pointer-coarse:min-h-12', className)}
    >
      <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <span aria-hidden className="min-w-0 flex-1 truncate">
        {label}
      </span>
      <div className="bg-desk relative grid min-w-30 shrink-0 auto-cols-fr grid-flow-col rounded-[6px] p-0.5 phone:min-w-43">
        {chosenAt >= 0 && (
          <span
            aria-hidden
            data-slot="dropdown-menu-choice-thumb"
            className="bg-sheet shadow-thumb duration-quick ease-entrance absolute inset-y-0.5 left-0.5 rounded-[4px] transition-[translate] motion-reduce:transition-none"
            style={{ width: `calc((100% - 4px) / ${options.length})`, translate: `${chosenAt * 100}%` }}
          />
        )}
        {options.map(({ value: option, label: name, icon: Glyph }) => (
          <DropdownMenuPrimitive.RadioItem
            key={option}
            value={option}
            textValue={label}
            title={Glyph ? name : undefined}
            aria-label={Glyph ? name : undefined}
            onSelect={(event) => event.preventDefault()}
            className="text-muted-foreground focus:text-foreground data-[state=checked]:text-foreground relative flex h-6 cursor-default items-center justify-center rounded-[4px] px-1.5 text-xs data-[state=checked]:font-medium pointer-coarse:h-10 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1 pointer-coarse:after:inset-x-0 phone:min-h-10! phone:text-sm!"
          >
            {Glyph ? <Glyph className="size-4" aria-hidden /> : name}
          </DropdownMenuPrimitive.RadioItem>
        ))}
      </div>
    </DropdownMenuPrimitive.RadioGroup>
  )
}
