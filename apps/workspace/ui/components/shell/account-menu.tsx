'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Brain,
  Building2,
  Compass,
  Globe,
  LogOut,
  MessagesSquare,
  Monitor,
  Moon,
  Palette,
  ServerCog,
  Sparkles,
  Sun,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

import { useAuth } from '@/adapters/auth/use-auth'
import { CountPill } from '@/components/ui/count-pill'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { DropdownMenuChoice } from '@/components/ui/dropdown-menu-choice'
import { useLayoutStore } from '@/features/layout/store'
import type { ThemeMode } from '@/features/layout/types'
import { useStartProductTour } from '@/features/onboarding/components/product-tour'
import {
  useFeedbackAvailable,
  useFeedbackUpdatedCount,
  useOpenFeedbackThreads,
} from '@/features/product-feedback/components'
import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { locales, useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { feedbackCopy } from '@/i18n/namespaces/feedback'
import { navCopy } from '@/i18n/namespaces/nav'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { cn } from '@/lib/utils'
import { ACCOUNT_MENU_ROW } from './account-menu-row'
import { under } from './org-sections'
import { OrganizationSwitcherMenu } from './organization-switcher'
import { jumpTargets, LEADER_KEY } from './shortcuts'

const THEMES: readonly { value: ThemeMode; icon: LucideIcon }[] = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
]

export interface AccountMenuProps {
  name: string
  email?: string | null
  organizationName?: string | null
  /** The button that opened the menu shows initials alone, so the menu says whose it is. */
  introduces: boolean
  authRequired: boolean
  canManagePlatform: boolean
  organizations: readonly SwitchableOrganization[]
}

export function AccountMenu({
  name,
  email,
  organizationName,
  introduces,
  authRequired,
  canManagePlatform,
  organizations,
}: AccountMenuProps): JSX.Element {
  const t = useTranslations(navCopy)
  const tc = useTranslations(commonCopy)
  const tFeedback = useTranslations(feedbackCopy)
  const { signOut } = useAuth()
  const theme = useLayoutStore((s) => s.theme)
  const setTheme = useLayoutStore((s) => s.setTheme)
  const { locale, setLocale, localeNames } = useLocale()
  const startTour = useStartProductTour()
  const openFeedbackThreads = useOpenFeedbackThreads()
  const feedbackUpdatedCount = useFeedbackUpdatedCount()
  const feedbackAvailable = useFeedbackAvailable()

  return (
    <>
      <Identity
        name={name}
        email={email === name ? null : email}
        organizationName={organizationName}
        introduces={introduces}
        note={authRequired ? null : t('userMenu.authNotConfigured')}
      />
      <Place href="/app/profile" icon={UserRound} label={t('userMenu.profile')} />
      <Place href="/app/memory" icon={Brain} label={t('userMenu.memory')} testId="user-menu-memory" />
      <Place href="/app/organization" icon={Building2} label={t('userMenu.organization')} />
      {organizations.length > 1 && <OrganizationSwitcherMenu organizations={organizations} />}
      {canManagePlatform && <Place href="/app/platform" icon={ServerCog} label={t('userMenu.platform')} />}

      <Divider />
      <DropdownMenuChoice
        className={cn(ACCOUNT_MENU_ROW, 'py-0')}
        icon={Palette}
        label={tc('theme.label')}
        value={theme}
        options={THEMES.map(({ value, icon }) => ({ value, icon, label: tc(`theme.${value}`) }))}
        onValueChange={setTheme}
      />
      <DropdownMenuChoice
        className={cn(ACCOUNT_MENU_ROW, 'py-0')}
        icon={Globe}
        label={tc('language.label')}
        value={locale}
        options={locales.map((code) => ({ value: code, label: localeNames[code] }))}
        onValueChange={setLocale}
      />

      <Divider />
      <Place href="/app/whats-new" icon={Sparkles} label={t('userMenu.whatsNew')} />
      <DropdownMenuItem onSelect={() => startTour()} className={ACCOUNT_MENU_ROW}>
        <Compass aria-hidden />
        {t('userMenu.productTour')}
      </DropdownMenuItem>
      {feedbackAvailable && (
        <DropdownMenuItem
          onSelect={() => openFeedbackThreads()}
          className={ACCOUNT_MENU_ROW}
          data-testid="user-menu-feedback-threads"
        >
          <MessagesSquare aria-hidden />
          <span className="flex-1">{tFeedback('threads.open')}</span>
          {feedbackUpdatedCount > 0 && (
            <CountPill tone="attention" aria-label={tFeedback('threads.newCount', { count: feedbackUpdatedCount })}>
              {feedbackUpdatedCount}
            </CountPill>
          )}
        </DropdownMenuItem>
      )}

      {authRequired && (
        <>
          <Divider />
          <DropdownMenuItem onSelect={() => void signOut()} className={ACCOUNT_MENU_ROW}>
            <LogOut aria-hidden />
            {tc('actions.signOut')}
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

/** The open rail's button already says the name and the office, so here stands only which sign-in it is. A phone's sheet covers that button. */
function Identity({
  name,
  email,
  organizationName,
  introduces,
  note,
}: Pick<AccountMenuProps, 'name' | 'email' | 'organizationName' | 'introduces'> & { note: ReactNode }): JSX.Element {
  const says = email || note
  return (
    <DropdownMenuLabel
      className={cn(
        'text-muted-foreground flex flex-col gap-0.5 px-2 pt-1.5 pb-2 text-xs font-normal',
        !introduces && !says && 'hidden phone:flex'
      )}
    >
      <span
        className={cn(
          'text-foreground truncate text-[13px] font-medium phone:text-base',
          !introduces && 'hidden phone:block'
        )}
      >
        {name}
      </span>
      {introduces && organizationName && <span className="truncate">{organizationName}</span>}
      {email && (
        <span className="truncate" title={email}>
          {email}
        </span>
      )}
      {note && <span>{note}</span>}
    </DropdownMenuLabel>
  )
}

function Place({
  href,
  icon: Icon,
  label,
  testId,
}: {
  href: string
  icon: LucideIcon
  label: string
  testId?: string
}): JSX.Element {
  const isHere = under(usePathname() ?? '', href)
  const { enabled } = useShortcutsPreference()
  const jumpKey = enabled ? jumpTargets({}).find((target) => target.href(null) === href)?.key : undefined
  return (
    <DropdownMenuItem asChild className={cn(ACCOUNT_MENU_ROW, isHere && 'bg-desk font-medium')}>
      <Link href={href} aria-current={isHere ? 'page' : undefined} data-testid={testId}>
        <Icon aria-hidden />
        <span className="flex-1 truncate">{label}</span>
        {jumpKey && (
          <DropdownMenuShortcut aria-hidden className="tracking-normal">
            {[LEADER_KEY, jumpKey].join(' ').toUpperCase()}
          </DropdownMenuShortcut>
        )}
      </Link>
    </DropdownMenuItem>
  )
}

function Divider(): JSX.Element {
  return <DropdownMenuSeparator className="mx-2 my-1.5" />
}
