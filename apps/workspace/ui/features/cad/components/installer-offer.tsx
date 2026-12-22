'use client'

import type { JSX } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyableValue } from '@/components/ui/copyable-value'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { isDesk, useThisComputer } from '../hooks/use-this-computer'
import { DOORWAY_PATH } from '../lib/office'
import { fileAddress, silentCommand } from '../lib/office-rollout'

/** One button with the file for the computer the person sits at, and what happens after it. */
export function InstallerOffer({ installers }: { installers: readonly CadInstaller[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const computer = useThisComputer()
  if (computer === null) return null
  const fitting = installers.find(({ system }) => system === computer)
  const others = installers.filter((installer) => installer !== fitting)
  return (
    <div className="flex flex-col items-start gap-5" data-testid="cad-installer" data-computer={computer}>
      {fitting ? (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button asChild size="lg" className="max-w-full" data-attr="cad-installer-download">
              <a href={fileAddress(fitting.system)} download>
                <Download aria-hidden />
                {t('install.action', { system: t(`install.system.${fitting.system}`) })}
              </a>
            </Button>
            <span className="text-meta text-muted-foreground">{t('setup.versions')}</span>
          </div>
          <Steps>
            <>
              {t('install.stepOpen')}
              {!fitting.signed && (
                <span className="text-muted-foreground mt-0.5 block">{t(`install.warning.${fitting.system}`)}</span>
              )}
            </>
            {t('install.stepStart')}
            {t('install.stepSignIn')}
          </Steps>
        </>
      ) : installers.length === 0 ? (
        <p className="text-sm text-pretty">{t('install.none')}</p>
      ) : isDesk(computer) ? (
        <p className="text-sm text-pretty">{t(`install.notYet.${computer}`)}</p>
      ) : (
        <>
          <p className="text-sm text-pretty">{t('install.elsewhere')}</p>
          <CopyableValue value={`${window.location.origin}${DOORWAY_PATH}`} className="text-left text-sm" />
        </>
      )}
      {computer !== 'handheld' && others.length > 0 && (
        <p className="text-meta text-muted-foreground flex flex-wrap gap-x-2">
          {t('install.others')}
          {others.map(({ system }) => (
            <a
              key={system}
              href={fileAddress(system)}
              download
              className="text-foreground underline underline-offset-4"
              data-attr="cad-installer-download-other"
            >
              {t(`install.system.${system}`)}
            </a>
          ))}
        </p>
      )}
    </div>
  )
}

const Steps = ({ children }: { children: JSX.Element[] | (JSX.Element | string)[] }): JSX.Element => (
  <ol className="flex flex-col gap-3">
    {children.map((step, index) => (
      <li key={index} className="flex gap-3 text-sm text-pretty">
        <span
          className="bg-desk text-meta flex size-6 shrink-0 items-center justify-center rounded-full font-medium tabular-nums"
          aria-hidden
        >
          {index + 1}
        </span>
        <span className="min-w-0 pt-0.5">{step}</span>
      </li>
    ))}
  </ol>
)

/** For the person who looks after the office: the file and the one command their IT needs. */
export function OfficeRollout({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <>
      <p className="text-muted-foreground text-sm text-pretty">{t('install.office.body')}</p>
      {installers.map((installer) => (
        <div key={installer.system} className="flex min-w-0 flex-col items-start gap-1" data-testid="cad-rollout">
          <a
            href={fileAddress(installer.system)}
            download
            className="text-sm underline underline-offset-4"
            data-attr="cad-rollout-file"
          >
            {t('install.office.file', { system: t(`install.system.${installer.system}`) })}
          </a>
          <CopyableValue
            value={silentCommand(installer, window.location.origin)}
            className="mx-0 bg-desk p-2 text-left font-mono"
          />
        </div>
      ))}
    </>
  )
}
