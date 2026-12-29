'use client'

import { createContext, useCallback, useContext, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ActionMenu } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { DOCUMENT_SCOPE_COPY } from './document-scope'
import {
  DEFAULT_DOCUMENT_ACTIONS,
  type DocumentActionKind,
} from './action-entries'
import {
  useDocumentActionMenu,
  type DocumentActionMenuProps,
} from './document-actions-menu'
import { MoreHorizontal } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import { Button } from '@/components/ui/button'
import { isRovingItem, rovingKey, useRovingStop } from '../../hooks/use-roving-focus'
import { itemKeyAction } from '../../lib/item-keys'
import { documentKey } from '../../lib/selection-key'
import { useSelectionMenuOf } from './selection-menu'

const TriggerContext = createContext<ReactNode>(null)

export function DocumentActionsTrigger(): ReactNode {
  return useContext(TriggerContext)
}

export interface DocumentObjectMenuProps extends Omit<DocumentActionMenuProps, 'actions' | 'live' | 'returnsFocusToObject' | 'downloads'> {
  actions?: readonly DocumentActionKind[]
  children: ReactNode
  asChild?: boolean
}

const OPENING_KEYS = new Set(['Enter', ' ', 'ArrowDown'])

/** The menu is mounted by the key that opens it, too late to know of it, so its first entry takes the focus here. */
const enterMenuAtFirst = (): number =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[role="menu"][data-state="open"] [role^="menuitem"]:not([data-disabled])')?.focus())

export function DocumentObjectMenu({
  children,
  actions = DEFAULT_DOCUMENT_ACTIONS,
  asChild = false,
  ...props
}: DocumentObjectMenuProps): ReactNode {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[props.scope])
  const [live, setLive] = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const { entries, dialogs, name, openByKey } = useDocumentActionMenu({ ...props, actions, live, returnsFocusToObject: true })
  const rovingStop = useRovingStop(rovingKey('file', props.document.id))
  const selectionMenu = useSelectionMenuOf(documentKey(props.document.id))
  const onObjectKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const kind = itemKeyAction(event)
    if (!kind || event.defaultPrevented) return
    if (!isRovingItem(event.target) || selectionMenu.isManySelected()) return
    if (!openByKey(kind)) return
    event.preventDefault()
    setLive(true)
  }
  const contextEntries = selectionMenu.entries ?? entries

  const openDropdown = useCallback(() => {
    setLive(true)
    setDropdownOpen(true)
  }, [])
  const onContextOpenChange = useCallback((open: boolean) => {
    if (open) setLive(true)
  }, [])

  const buttonProps = {
    type: 'button' as const,
    variant: 'ghost' as const,
    size: 'icon' as const,
    className: 'size-8 shrink-0 rounded-full',
    'aria-label': t('actions.label', { name }),
    'aria-haspopup': 'menu' as const,
    title: t('actions.menuLabel'),
    ...rovingStop,
  }
  const icon = <MoreHorizontal className="size-4" aria-hidden />

  const trigger = live ? (
    <ActionMenu
      mode="dropdown"
      subject={name}
      entries={entries}
      open={dropdownOpen}
      onOpenChange={setDropdownOpen}
      trigger={
        <Button {...buttonProps} data-testid="document-actions-trigger">
          {icon}
        </Button>
      }
    />
  ) : (
    <Button
      {...buttonProps}
      data-testid="document-actions-trigger"
      aria-expanded={false}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0 || event.ctrlKey) return
        event.preventDefault()
        openDropdown()
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (!OPENING_KEYS.has(event.key)) return
        event.preventDefault()
        openDropdown()
        enterMenuAtFirst()
      }}
    >
      {icon}
    </Button>
  )

  return (
    <TriggerContext.Provider value={trigger}>
      <ActionMenu mode="context" subject={selectionMenu.entries ? undefined : name} entries={contextEntries} asChild={asChild} keepHost onOpenChange={onContextOpenChange}>
        {asChild ? <Slot onKeyDown={onObjectKeyDown}>{children}</Slot> : <div className="contents" onKeyDown={onObjectKeyDown}>{children}</div>}
      </ActionMenu>
      {dialogs}
    </TriggerContext.Provider>
  )
}
