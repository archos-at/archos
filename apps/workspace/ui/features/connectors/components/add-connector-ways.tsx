'use client'

import type { JSX } from 'react'
import { Plus, Search } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { AddConnectorStart } from '../hooks/use-adding'

export const ADD_BUTTONS = '[data-testid="add-connector-open"], [data-testid="add-connector-browse"]'

interface AddConnectorWaysProps {
  onStart: (start: AddConnectorStart) => void
}

export function AddConnectorMenu({ onStart }: AddConnectorWaysProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const ways: ActionMenuEntry[] = [
    {
      type: 'item',
      id: 'browse',
      label: t('browse'),
      hint: t('browseHint'),
      icon: Search,
      movesFocus: true,
      onSelect: () => onStart('store'),
      testId: 'add-connector-browse',
      attr: 'add-connector-browse',
    },
    {
      type: 'item',
      id: 'own',
      label: t('addByAddress'),
      hint: t('addByAddressHint'),
      icon: Plus,
      movesFocus: true,
      onSelect: () => onStart('form'),
      testId: 'add-connector-own',
      attr: 'add-connector-own',
    },
  ]
  return (
    <ActionMenu
      mode="dropdown"
      entries={ways}
      contentClassName="w-80"
      trigger={
        <Button variant="secondary" data-testid="add-connector-open" data-attr="add-connector-open">
          <Plus aria-hidden />
          {t('add')}
        </Button>
      }
    />
  )
}

/** Where there is no connector yet: both ways in sight. */
export function FirstConnectorButtons({ onStart }: AddConnectorWaysProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  return (
    <div className="flex flex-col items-center gap-2">
      <Button onClick={() => onStart('store')} data-testid="add-connector-browse" data-attr="add-connector-browse">
        <Search aria-hidden />
        {t('empty.browse')}
      </Button>
      <Button
        variant="ghost"
        className="text-muted-foreground"
        onClick={() => onStart('form')}
        data-testid="add-connector-own"
        data-attr="add-connector-own"
      >
        {t('addByAddress')}
      </Button>
    </div>
  )
}
