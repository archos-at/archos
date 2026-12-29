'use client'

import type { JSX } from 'react'
import { useCallback, useState } from 'react'
import { ArrowLeftRight, Check } from 'lucide-react'
import { useAuth } from '@workos-inc/authkit-nextjs/components'

import { Arrival } from '@/components/motion/height-arrival'
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { isFrameworkControlFlow } from '@/lib/analytics/control-flow-error'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { cn } from '@/lib/utils'
import { ACCOUNT_MENU_ROW } from './account-menu-row'
import { FIRST_PLACE } from './landing'

const AFTER_SWITCH = FIRST_PLACE

export function isNavigatingAway(error: unknown): boolean {
  return isFrameworkControlFlow(error)
}

export interface OrganizationSwitch {
  pending: string | null
  failed: boolean
  switchTo: (organizationId: string) => Promise<void>
}

export function useOrganizationSwitch(after: string = AFTER_SWITCH): OrganizationSwitch {
  const { switchToOrganization } = useAuth()
  const [pending, setPending] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const switchTo = useCallback(
    async (organizationId: string) => {
      setPending(organizationId)
      setFailed(false)
      try {
        await switchToOrganization(organizationId)
      } catch (error) {
        if (isNavigatingAway(error)) return
        setPending(null)
        setFailed(true)
        return
      }
      window.location.assign(after)
    },
    [after, switchToOrganization],
  )
  return { pending, failed, switchTo }
}

export function OrganizationSwitcherMenu({
  organizations,
}: {
  organizations: readonly SwitchableOrganization[]
}): JSX.Element {
  const t = useTranslations(navCopy)
  const { pending, failed, switchTo } = useOrganizationSwitch()

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={ACCOUNT_MENU_ROW} data-testid="user-menu-switch-organization">
        <ArrowLeftRight aria-hidden />
        {t('userMenu.switchOrganization')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-60 phone:px-4">
        {organizations.map((organization) => (
          <DropdownMenuItem
            key={organization.id}
            disabled={organization.current || pending !== null}
            onSelect={(event) => {
              event.preventDefault()
              void switchTo(organization.id)
            }}
            className={cn(ACCOUNT_MENU_ROW, organization.current && 'data-[disabled]:opacity-100')}
          >
            <span className="flex-1 truncate">{organization.name}</span>
            {organization.current && <Check className="size-4" aria-label={t('userMenu.currentOrganization')} />}
            {pending === organization.id && (
              <span className="animate-arrive text-xs text-muted-foreground">{t('userMenu.switchingOrganization')}</span>
            )}
          </DropdownMenuItem>
        ))}
        <Arrival>
          {failed && (
            <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
              {t('userMenu.switchOrganizationFailed')}
            </p>
          )}
        </Arrival>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
