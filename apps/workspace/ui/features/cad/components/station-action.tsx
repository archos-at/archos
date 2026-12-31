'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { insideTheProgram } from '@/components/shell/inside-program'
import { FIRST_PLACE } from '@/components/shell/landing'
import { useOrganizationSwitch } from '@/components/shell/organization-switcher'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { Arrival } from '@/components/motion/height-arrival'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { PROGRAM_LANGUAGE_PARAMETER } from '@/lib/cad/program-page'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'
import { useSignInLink } from '@/shared/hooks/use-sign-in-link'
import { useHostPairing } from '../hooks/use-pairing'
import { openOutside } from '../lib/host'
import { DOORWAY_PATH, INSTALLATION_PATH, type CadOffice } from '../lib/office'
import type { Waiting, WaitingKind } from '../lib/station'
import { MoreInPlace } from './more-in-place'
import { usePairingProblem } from './pairing'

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

/** The press that solves a state; where none does, `leave` offers to go on without the model. Two offices are two ways out. */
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
      return theirs ? (
        <div className="flex flex-col items-center gap-2">
          <SwitchOffice to={theirs} size={size} />
          {leave && office.name && <ConnectHere office={office.name} size={size} />}
        </div>
      ) : (
        <ConnectHere size={size} />
      )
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

/** For a person who is in the wrong office: every other one of theirs. */
export function OtherOffices({ office }: { office: CadOffice }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const others = office.organizations.filter(({ current }) => !current)
  if (others.length === 0) return null
  return (
    <MoreInPlace label={t('link.otherOffice')} data-attr="cad-other-offices">
      <ul className="flex flex-col items-start gap-2">
        {others.map((other) => (
          <li key={other.id} className="max-w-full">
            <SwitchOffice to={other} size="sm" variant="secondary" />
          </li>
        ))}
      </ul>
    </MoreInPlace>
  )
}

function SwitchOffice({
  to,
  size,
  variant = 'default',
}: {
  to: SwitchableOrganization
  size: 'default' | 'sm'
  variant?: 'default' | 'secondary'
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { pending, failed, switchTo } = useOrganizationSwitch(insideTheProgram() ? `${DOORWAY_PATH}?${PROGRAM_LANGUAGE_PARAMETER}=${locale}` : DOORWAY_PATH)
  return (
    <>
      <BusyButton
        type="button"
        size={size}
        variant={variant}
        className={WRAPPING_LABEL[size]}
        busy={pending !== null}
        busyLabel={t('station.switching')}
        onClick={() => void switchTo(to.id)}
        data-attr="cad-office-switch"
      >
        {t('station.switchTo', { office: to.name })}
      </BusyButton>
      <Arrival>
        {failed && (
          <p role="alert" className="text-destructive pt-1 text-sm">
            {t('station.switchFailed')}
          </p>
        )}
      </Arrival>
    </>
  )
}

function ConnectHere({ office, size }: { office?: string; size: 'default' | 'sm' }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { waiting, problem, connect } = useHostPairing()
  const pairingProblem = usePairingProblem()
  return (
    <>
      <BusyButton
        type="button"
        size={size}
        variant={office ? 'secondary' : 'default'}
        className={WRAPPING_LABEL[size]}
        busy={waiting}
        busyLabel={t('connect.insideWaiting')}
        onClick={() => void connect()}
        data-attr="cad-machine-connect"
      >
        {office ? t('connect.withOffice', { office }) : t('connect.here')}
      </BusyButton>
      <Arrival>
        {problem && (
          <p role="alert" className="text-destructive pt-1 text-sm">
            {pairingProblem(problem)}
          </p>
        )}
      </Arrival>
    </>
  )
}
