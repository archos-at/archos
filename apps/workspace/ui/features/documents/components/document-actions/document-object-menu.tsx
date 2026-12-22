'use client'

import { createContext, useCallback, useContext, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { DOCUMENT_SCOPE_COPY } from './document-scope'
import {
  DEFAULT_DOCUMENT_ACTIONS,
  type DocumentActionKind,
} from './action-entries'
import {
  useDocumentActionMenu,
  type DocumentActionsMenuProps,
} from './document-actions-menu'
import { MoreHorizontal } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import { Button } from '@/components/ui/button'
import { isRovingItem, rovingKey, useRovingStop } from '../../hooks/use-roving-focus'
import { documentKey, type SelectionKey } from '../../lib/selection-key'

const TriggerContext = createContext<ReactNode>(null)

export interface DocumentSelectionMenu {
  ids: ReadonlySet<SelectionKey>
  entries: readonly ActionMenuEntry[]
}

export const DocumentSelectionMenuContext = createContext<DocumentSelectionMenu | null>(null)

export function DocumentActionsTrigger(): ReactNode {
  return useContext(TriggerContext)
}

export interface DocumentObjectMenuProps extends Omit<
  DocumentActionsMenuProps,
  'trigger' | 'align' | 'side' | 'actions'
> {
  actions?: readonly DocumentActionKind[]
  children: ReactNode
  asChild?: boolean
}

const OPENING_KEYS = new Set(['Enter', ' ', 'ArrowDown'])
const DIALOG_KEYS: Record<string, 'rename' | 'delete'> = { F2: 'rename', Delete: 'delete' }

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
  const selectionMenu = useContext(DocumentSelectionMenuContext)
  const manySelected = (selectionMenu?.ids.size ?? 0) > 1
  const onObjectKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const kind = DIALOG_KEYS[event.key]
    if (!kind || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!isRovingItem(event.target) || manySelected) return
    if (!openByKey(kind)) return
    event.preventDefault()
    setLive(true)
  }
  const contextEntries =
    selectionMenu && selectionMenu.ids.size > 1 && selectionMenu.ids.has(documentKey(props.document.id)) ? selectionMenu.entries : entries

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
      }}
    >
      {icon}
    </Button>
  )

  return (
    <TriggerContext.Provider value={trigger}>
      <ActionMenu mode="context" entries={contextEntries} asChild={asChild} keepHost onOpenChange={onContextOpenChange}>
        {asChild ? <Slot onKeyDown={onObjectKeyDown}>{children}</Slot> : <div className="contents" onKeyDown={onObjectKeyDown}>{children}</div>}
      </ActionMenu>
      {dialogs}
    </TriggerContext.Provider>
  )
}
