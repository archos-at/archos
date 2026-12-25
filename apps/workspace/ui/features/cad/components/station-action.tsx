'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { FIRST_PLACE } from '@/components/shell/landing'
import { useOrganizationSwitch } from '@/components/shell/organization-switcher'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { useSignInLink } from '@/shared/hooks/use-sign-in-link'
import { useHostPairing } from '../hooks/use-pairing'
import { openOutside } from '../lib/host'
import { DOORWAY_PATH, INSTALLATION_PATH, type CadOffice } from '../lib/office'
import type { Waiting, WaitingKind } from '../lib/station'

type Solution = 'sign-in' | 'office' | 'install' | 'without' | null

const SOLUTION: Readonly<Record<WaitingKind, Solution>> = {
  loading: null,
  connecting: null,
  asking: null,
  offline: null,
  unreachable: null,
  'signed-out': 'sign-in',
  'other-office': 'office',
  missing: 'install',
  outdated: 'install',
  slow: 'without',
  stopped: 'without',
  locked: 'without',
  unsupported: 'without',
  blocked: 'without',
  trouble: 'without',
  'no-model': 'without',
  away: 'without',
  'switched-off': 'without',
}

/** The one press that solves a state; where none does, `leave` offers to go on without the model. */
export function StationAction({
  station,
  office,
  leave = true,
  size = 'default',
}: {
  station: Waiting
  office: CadOffice
  leave?: boolean
  size?: 'default' | 'sm'
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  switch (SOLUTION[station.kind]) {
    case 'sign-in':
      return <SignIn size={size} />
    case 'office': {
      const theirs = office.organizations.find(({ name }) => name === station.name)
      return theirs ? <SwitchOffice to={theirs} size={size} /> : <ConnectHere size={size} />
    }
    case 'install':
      return (
        <Button
          type="button"
          size={size}
          onClick={() => openOutside(INSTALLATION_PATH)}
          data-attr="cad-installation-open"
        >
          {t(station.kind === 'missing' ? 'station.install' : 'station.update')}
        </Button>
      )
    case 'without':
      return leave ? (
        <Button asChild variant="secondary" size={size} data-attr="cad-without-model">
          <Link href={FIRST_PLACE}>{t('station.without')}</Link>
        </Button>
      ) : null
    case null:
      return null
  }
}

function SignIn({ size }: { size: 'default' | 'sm' }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { href, target, rel } = useSignInLink()
  return (
    <Button asChild size={size} data-attr="cad-sign-in">
      <a href={href} target={target} rel={rel}>
        {t('station.signIn')}
      </a>
    </Button>
  )
}

function SwitchOffice({ to, size }: { to: SwitchableOrganization; size: 'default' | 'sm' }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { pending, switchTo } = useOrganizationSwitch(DOORWAY_PATH)
  return (
    <BusyButton
      type="button"
      size={size}
      busy={pending !== null}
      busyLabel={t('station.switching')}
      onClick={() => void switchTo(to.id)}
      data-attr="cad-office-switch"
    >
      {t('station.switchTo', { office: to.name })}
    </BusyButton>
  )
}

function ConnectHere({ size }: { size: 'default' | 'sm' }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { waiting, connect } = useHostPairing()
  return (
    <BusyButton
      type="button"
      size={size}
      busy={waiting}
      busyLabel={t('connect.insideWaiting')}
      onClick={() => void connect()}
      data-attr="cad-machine-connect"
    >
      {t('connect.here')}
    </BusyButton>
  )
}
