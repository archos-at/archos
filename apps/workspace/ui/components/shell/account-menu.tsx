'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Brain,
  Building2,
  CircleHelp,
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
import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { locales, useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { commonCopy } from '@/i18n/namespaces/common'
import { feedbackCopy } from '@/i18n/namespaces/feedback'
import { navCopy } from '@/i18n/namespaces/nav'
import { HELP_PATH } from '@/lib/features/help-paths'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { cn } from '@/lib/utils'
import { ACCOUNT_MENU_ROW } from './account-menu-row'
import { CAD_PLACES, MENU_ENTRY_OF, menuCadPlaces } from './cad-places'
import { useCadWayIn } from './cad-way-in'
import { under } from './org-sections'
import { OrganizationSwitcherMenu } from './organization-switcher'
import { jumpTargets, LEADER_KEY } from './shortcuts'

const THEMES = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
] as const

type Theme = (typeof THEMES)[number]['value']

export interface AccountMenuProps {
  name: string
  email?: string | null
  organizationName?: string | null
  /** The button that opened the menu shows initials alone, so the menu says whose it is. */
  introduces: boolean
  /** Shown by the CAD program, the menu holds what concerns the window beside the drawing. */
  inside: boolean
  authRequired: boolean
  canManagePlatform: boolean
  organizations: readonly SwitchableOrganization[]
  theme: Theme
  onThemeChange: (theme: Theme) => void
  onStartTour: () => void
  unseenNews?: boolean
  /** Null where the office has no feedback to come back to. */
  feedback: { updatedCount: number; onOpen: () => void } | null
}

export function AccountMenu({
  name,
  email,
  organizationName,
  introduces,
  inside,
  authRequired,
  canManagePlatform,
  organizations,
  theme,
  onThemeChange,
  onStartTour,
  unseenNews = false,
  feedback,
}: AccountMenuProps): JSX.Element {
  const t = useTranslations(navCopy)
  const tc = useTranslations(commonCopy)
  const tFeedback = useTranslations(feedbackCopy)
  const { signOut } = useAuth()
  const { locale, setLocale, localeNames } = useLocale()

  return (
    <>
      <Identity
        name={name}
        email={email === name ? null : email}
        organizationName={organizationName}
        introduces={introduces}
        note={authRequired ? null : t('userMenu.authNotConfigured')}
      />
      {!inside && (
        <>
          <Place href="/app/profile" icon={UserRound} label={t('userMenu.profile')} />
          <Place href="/app/memory" icon={Brain} label={t('userMenu.memory')} testId="user-menu-memory" />
        </>
      )}
      <CadPlaces />
      {!inside && <Place href="/app/organization" icon={Building2} label={t('userMenu.organization')} />}
      {organizations.length > 1 && <OrganizationSwitcherMenu organizations={organizations} />}
      {canManagePlatform && !inside && <Place href="/app/platform" icon={ServerCog} label={t('userMenu.platform')} />}

      <Divider />
      <DropdownMenuChoice
        className={cn(ACCOUNT_MENU_ROW, 'py-0')}
        icon={Palette}
        label={tc('theme.label')}
        value={theme}
        options={THEMES.map(({ value, icon }) => ({ value, icon, label: tc(`theme.${value}`) }))}
        onValueChange={onThemeChange}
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
      <Place href={HELP_PATH} icon={CircleHelp} label={t('userMenu.help')} testId="user-menu-help" />
      {!inside && (
        <>
          <Place href="/app/whats-new" icon={Sparkles} label={t('userMenu.whatsNew')} mark={unseenNews ? t('userMenu.whatsNewUnseen') : undefined} />
          <DropdownMenuItem onSelect={() => onStartTour()} className={ACCOUNT_MENU_ROW}>
            <Compass aria-hidden />
            {t('userMenu.productTour')}
          </DropdownMenuItem>
        </>
      )}
      {feedback && (
        <DropdownMenuItem
          onSelect={() => feedback.onOpen()}
          className={ACCOUNT_MENU_ROW}
          data-testid="user-menu-feedback-threads"
        >
          <MessagesSquare aria-hidden />
          <span className="flex-1">{tFeedback('threads.open')}</span>
          {feedback.updatedCount > 0 && (
            <CountPill tone="attention" aria-label={tFeedback('threads.newCount', { count: feedback.updatedCount })}>
              {feedback.updatedCount}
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
  mark,
  testId,
  attr,
}: {
  href: string
  icon: LucideIcon
  label: string
  mark?: string
  testId?: string
  attr?: string
}): JSX.Element {
  const isHere = under(usePathname() ?? '', href)
  const { enabled } = useShortcutsPreference()
  const jumpKey = enabled ? jumpTargets({}).find((target) => target.href(null) === href)?.key : undefined
  return (
    <DropdownMenuItem asChild className={cn(ACCOUNT_MENU_ROW, isHere && 'bg-desk font-medium')}>
      <Link href={href} aria-current={isHere ? 'page' : undefined} data-testid={testId} data-attr={attr}>
        <Icon aria-hidden />
        <span className="flex-1 truncate">{label}</span>
        {mark && <CountPill tone="muted">{mark}</CountPill>}
        {jumpKey && (
          <DropdownMenuShortcut aria-hidden className="tracking-normal">
            {[LEADER_KEY, jumpKey].join(' ').toUpperCase()}
          </DropdownMenuShortcut>
        )}
      </Link>
    </DropdownMenuItem>
  )
}

function CadPlaces(): JSX.Element | null {
  const tCad = useTranslations(cadCopy)
  if (!useCadWayIn()) return null
  return (
    <>
      {menuCadPlaces().map((place) => (
        <Place key={place} href={CAD_PLACES[place].path} icon={MENU_ENTRY_OF[place].icon} label={tCad(CAD_PLACES[place].title)} attr={MENU_ENTRY_OF[place].attr} />
      ))}
    </>
  )
}

function Divider(): JSX.Element {
  return <DropdownMenuSeparator className="mx-2 my-1.5" />
}
