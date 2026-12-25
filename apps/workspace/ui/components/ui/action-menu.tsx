'use client'

import { Fragment, useRef, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'

export type ActionMenuItemEntry = {
  type: 'item'
  id: string
  label: string
  icon?: LucideIcon
  variant?: 'default' | 'destructive'
  disabled?: boolean
  hint?: string
  onSelect?: () => void
  movesFocus?: boolean
  href?: string
  download?: boolean
  testId?: string
  attr?: string
}

export type ActionMenuSeparatorEntry = { type: 'separator' }

export type ActionMenuLabelEntry = { type: 'label'; label: string }

export type ActionMenuRadioEntry = {
  type: 'radio-group'
  value: string
  onValueChange: (value: string) => void
  items: { value: string; label: string; testId?: string }[]
}

export type ActionMenuSubmenuEntry = { type: 'submenu'; id: string; menu: ReactNode }

export type ActionMenuEntry =
  | ActionMenuItemEntry
  | ActionMenuSeparatorEntry
  | ActionMenuLabelEntry
  | ActionMenuRadioEntry
  | ActionMenuSubmenuEntry

type MenuParts = {
  submenus: boolean
  Item: typeof DropdownMenuItem
  Label: typeof DropdownMenuLabel
  Separator: typeof DropdownMenuSeparator
  RadioGroup: typeof DropdownMenuRadioGroup
  RadioItem: typeof DropdownMenuRadioItem
}

const DROPDOWN_PARTS: MenuParts = {
  submenus: true,
  Item: DropdownMenuItem,
  Label: DropdownMenuLabel,
  Separator: DropdownMenuSeparator,
  RadioGroup: DropdownMenuRadioGroup,
  RadioItem: DropdownMenuRadioItem,
}

const CONTEXT_PARTS: MenuParts = {
  submenus: false,
  Item: ContextMenuItem,
  Label: ContextMenuLabel,
  Separator: ContextMenuSeparator,
  RadioGroup: ContextMenuRadioGroup,
  RadioItem: ContextMenuRadioItem,
}

function renderEntries(entries: readonly ActionMenuEntry[], parts: MenuParts, onHandOff: () => void = () => {}): ReactNode {
  return entries.map((entry, index) => {
    switch (entry.type) {
      case 'separator':
        return <parts.Separator key={`sep-${index}`} />
      case 'label':
        return (
          <parts.Label key={`label-${index}`} className="text-muted-foreground text-xs font-medium">
            {entry.label}
          </parts.Label>
        )
      case 'item': {
        const Icon = entry.icon
        const content = (
          <>
            {Icon ? <Icon className="size-4" aria-hidden /> : null}
            {entry.hint ? (
              <span className="flex min-w-0 flex-col">
                <span>{entry.label}</span>
                <span className="text-muted-foreground text-xs leading-snug">{entry.hint}</span>
              </span>
            ) : (
              entry.label
            )}
          </>
        )
        if (entry.href) {
          return (
            <parts.Item key={entry.id} variant={entry.variant} disabled={entry.disabled} onSelect={entry.onSelect} asChild>
              <a
                href={entry.href}
                data-testid={entry.testId}
                data-attr={entry.attr}
                {...(entry.download ? { download: true } : { target: '_blank', rel: 'noreferrer' })}
              >
                {content}
              </a>
            </parts.Item>
          )
        }
        return (
          <parts.Item
            key={entry.id}
            variant={entry.variant}
            disabled={entry.disabled}
            onSelect={
              entry.movesFocus
                ? () => {
                    onHandOff()
                    entry.onSelect?.()
                  }
                : entry.onSelect
            }
            data-testid={entry.testId}
            data-attr={entry.attr}
          >
            {content}
          </parts.Item>
        )
      }
      case 'radio-group':
        return (
          <parts.RadioGroup
            key={`radio-${index}`}
            value={entry.value}
            onValueChange={entry.onValueChange}
          >
            {entry.items.map((item) => (
              <parts.RadioItem key={item.value} value={item.value} data-testid={item.testId}>
                {item.label}
              </parts.RadioItem>
            ))}
          </parts.RadioGroup>
        )
      case 'submenu':
        return parts.submenus ? <Fragment key={entry.id}>{entry.menu}</Fragment> : null
      default: {
        const _exhaustive: never = entry
        return _exhaustive
      }
    }
  })
}

/** These entries inside a dropdown another component opens, such as a menu at the point of a right-click. */
export function DropdownMenuEntries({ entries }: { entries: readonly ActionMenuEntry[] }): ReactNode {
  return renderEntries(entries, DROPDOWN_PARTS)
}

const SUBJECT = 'hidden truncate pb-2 text-section font-medium phone:block'

export interface ActionMenuProps {
  entries: readonly ActionMenuEntry[]
  mode: 'dropdown' | 'context'
  trigger?: ReactNode
  children?: ReactNode
  contentClassName?: string
  align?: 'start' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
  onOpenChange?: (open: boolean) => void
  open?: boolean
  asChild?: boolean
  keepHost?: boolean
  /** What the actions are for: a phone's sheet covers the row that was pressed, so it says so itself. */
  subject?: string
}

export function ActionMenu({
  entries,
  mode,
  trigger,
  children,
  contentClassName = 'w-56',
  align = 'end',
  side = 'bottom',
  onOpenChange,
  open,
  asChild = false,
  keepHost = false,
  subject,
}: ActionMenuProps): ReactNode {
  const handedOff = useRef(false)
  const handOff = (): void => {
    handedOff.current = true
  }
  const keepHandedOffFocus = (event: Event): void => {
    if (handedOff.current) event.preventDefault()
    handedOff.current = false
  }
  if (entries.length === 0 && !(mode === 'context' && keepHost)) {
    return mode === 'context' ? (children ?? null) : null
  }

  if (mode === 'dropdown') {
    if (!trigger) return null
    return (
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent
          align={align}
          side={side}
          className={contentClassName}
          onCloseAutoFocus={keepHandedOffFocus}
        >
          {subject && <DropdownMenuLabel className={SUBJECT}>{subject}</DropdownMenuLabel>}
          {renderEntries(entries, DROPDOWN_PARTS, handOff)}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger asChild>
        {asChild ? children : <div className="h-full min-w-0">{children}</div>}
      </ContextMenuTrigger>
      <ContextMenuContent className={contentClassName} onCloseAutoFocus={keepHandedOffFocus}>
        {subject && <ContextMenuLabel className={SUBJECT}>{subject}</ContextMenuLabel>}
        {renderEntries(entries, CONTEXT_PARTS, handOff)}
      </ContextMenuContent>
    </ContextMenu>
  )
}
