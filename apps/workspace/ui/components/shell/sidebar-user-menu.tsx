'use client'

import * as React from 'react'
import { ChevronsUpDown } from 'lucide-react'

import { useAuth } from '@/adapters/auth/use-auth'
import { AttentionDot } from '@/components/ui/attention-dot'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { personInitials } from '@/components/ui/avatar-identity'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLayoutStore } from '@/features/layout/store'
import { useStartProductTour } from '@/features/onboarding/components/product-tour'
import {
  useFeedbackAvailable,
  useFeedbackUpdatedCount,
  useOpenFeedbackThreads,
} from '@/features/product-feedback/components'
import { useTranslations } from '@/i18n'
import { feedbackCopy } from '@/i18n/namespaces/feedback'
import { navCopy } from '@/i18n/namespaces/nav'
import { cn } from '@/lib/utils'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { AccountMenu } from './account-menu'
import { useInsideProgram } from './inside-program'
import { useUnseenNews } from './unseen-news'

export interface SidebarUser {
  name?: string | null
  email?: string | null
  image?: string | null
}

export interface SidebarUserMenuProps {
  user?: SidebarUser
  authRequired: boolean
  menuSide?: 'top' | 'bottom' | 'right'
  menuAlign?: 'start' | 'end'
  menuSideOffset?: number
  menuMatchTrigger?: boolean
  compact?: boolean
  canManagePlatform?: boolean
  organizations?: readonly SwitchableOrganization[]
  avatarSizeClass?: string
  organizationName?: string | null
  tourAnchor?: string
}

export function SidebarUserMenu({
  user,
  authRequired,
  menuSide = 'top',
  menuAlign = 'start',
  menuSideOffset = 4,
  menuMatchTrigger = false,
  compact = false,
  canManagePlatform = false,
  organizations = [],
  avatarSizeClass = 'size-[30px]',
  organizationName = null,
  tourAnchor,
}: SidebarUserMenuProps) {
  const { user: authUser } = useAuth()
  const t = useTranslations(navCopy)
  const theme = useLayoutStore((s) => s.theme)
  const setTheme = useLayoutStore((s) => s.setTheme)
  const startTour = useStartProductTour()
  const openFeedbackThreads = useOpenFeedbackThreads()
  const inside = useInsideProgram()
  const feedbackAvailable = useFeedbackAvailable() && !inside
  const updatedCount = useFeedbackUpdatedCount()
  const feedbackUpdatedCount = inside ? 0 : updatedCount
  const unseenNews = useUnseenNews()
  const tFeedback = useTranslations(feedbackCopy)

  const displayName = user?.name || user?.email || t('userMenu.defaultUser')
  const initial = personInitials(String(displayName))
  const menuLabel = [
    t('userMenu.label', { name: displayName }),
    ...(organizationName ? [organizationName] : []),
    ...(feedbackUpdatedCount > 0 ? [tFeedback('threads.newsDot')] : []),
  ].join(', ')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'group/user flex items-center text-left text-sm',
          'transition-colors duration-quick ease-out hover:duration-0 hover:bg-desk in-data-[sidebar=sidebar]:hover:bg-selected',
          'data-[state=open]:bg-desk in-data-[sidebar=sidebar]:data-[state=open]:bg-selected',
          'in-data-[sidebar=sidebar]:active:bg-pressed motion-reduce:transition-none',
          compact
            ? 'h-11 w-8 justify-center rounded-control p-0 pointer-coarse:w-11'
            : // The 24px disc at 20–44 stands on the icons' axis, and a 7px gap puts the name on the labels' edge.
              'h-11 w-full gap-[7px] rounded-control pl-2 pr-3',
        )}
        aria-label={menuLabel}
        data-tour={tourAnchor}
      >
        <span className="relative flex shrink-0">
          {/* A reply from the team that builds the agent waits under „Mein Feedback": the
              count is on that row, one level down, and without a mark here
              nobody opens the menu to find it. */}
          <AttentionDot show={feedbackUpdatedCount > 0} className="ring-sidebar absolute -top-1 -right-1 z-10 size-2" />
          {/* The disc is a fill one step down from its plane: the kit's on
              paper, the picked grey on the rail's desk. White on the rail is
              where the reader is, and nothing else. */}
          <Avatar className={avatarSizeClass}>
            {(authUser?.image ?? user?.image) && <AvatarImage src={authUser?.image ?? user?.image ?? undefined} alt="" />}
            <AvatarFallback
              data-initials={initial}
              className="in-data-[sidebar=sidebar]:bg-selected in-data-[sidebar=sidebar]:text-foreground text-xs font-medium before:content-[attr(data-initials)]"
            />
          </Avatar>
        </span>
        {!compact && (
          <>
            <span className="flex min-w-0 flex-1 flex-col" data-rail-wide="">
              <span className="text-foreground truncate text-[13px] leading-[18px] font-medium">{displayName}</span>{' '}
              {organizationName && (
                <span className="text-muted-foreground truncate text-xs leading-4" title={organizationName}>{organizationName}</span>
              )}
            </span>
            <ChevronsUpDown data-rail-wide="" className="text-muted-foreground size-4 shrink-0" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={menuAlign}
        side={menuSide}
        sideOffset={menuSideOffset}
        className={cn(
          'phone:px-4',
          menuMatchTrigger ? 'w-(--radix-dropdown-menu-trigger-width) max-w-72 min-w-60' : 'w-62'
        )}
      >
        <AccountMenu
          name={displayName}
          email={user?.email}
          organizationName={organizationName}
          introduces={compact}
          insideProgram={inside}
          authRequired={authRequired}
          canManagePlatform={canManagePlatform}
          organizations={organizations}
          theme={theme}
          onThemeChange={setTheme}
          onStartTour={startTour}
          unseenNews={unseenNews}
          feedback={feedbackAvailable ? { updatedCount: feedbackUpdatedCount, onOpen: openFeedbackThreads } : null}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
