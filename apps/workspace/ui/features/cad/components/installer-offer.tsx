'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { Check, Download, FileDown, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyableValue } from '@/components/ui/copyable-value'
import { useTranslations } from '@/i18n'
import { capturePosthog } from '@/lib/analytics/posthog'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller, CadSystem } from '@/lib/cad/setup-wire'
import { isDesk, useThisComputer } from '../hooks/use-this-computer'
import { DOORWAY_PATH } from '../lib/office'
import { fileAddress } from '../lib/office-rollout'
import { InstallerWarning } from './installer-warning'
import { usePlaceName } from './place-link'
import { Step } from './step'

/** The file for the computer the person sits at, or a choice where the browser does not say which that is. */
export function InstallerOffer({ installers }: { installers: readonly CadInstaller[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const computer = useThisComputer()
  const [taken, setTaken] = useState<CadSystem | null>(null)
  useEffect(() => {
    if (computer !== null) capturePosthog('cad_installer_offered', { computer, offered: installers.length })
  }, [computer, installers.length])
  if (computer === null) return null
  const choices = installers.filter(({ system }) => system === computer || computer === 'other')
  const others = computer === 'handheld' ? [] : installers.filter((installer) => !choices.includes(installer))
  const takenHere = choices.find(({ system }) => system === taken) ?? null
  return (
    <div className="flex flex-col items-start gap-5" data-testid="cad-installer" data-computer={computer}>
      {choices.length > 0 ? (
        <>
          {takenHere === null ? (
            <Choices installers={choices} asks={computer === 'other'} onTake={({ system }) => setTaken(system)} />
          ) : (
            <p role="status" className="flex items-center gap-2 font-medium">
              <Check className="text-success size-4 shrink-0" aria-hidden />
              {t('install.taken')}
            </p>
          )}
          <Steps first={takenHere ?? (choices.length === 1 ? choices[0] : null)} started={takenHere !== null} />
          {takenHere && (
            <a href={fileAddress(takenHere.system)} download className="text-meta text-muted-foreground underline underline-offset-4" data-attr="cad-installer-again">
              {t('install.again')}
            </a>
          )}
        </>
      ) : installers.length === 0 ? (
        <p className="text-sm text-pretty">{t('install.none')}</p>
      ) : isDesk(computer) ? (
        <p className="text-sm text-pretty">{t(`install.notYet.${computer}`)}</p>
      ) : (
        <>
          <p className="text-sm text-pretty">{t('install.elsewhere')}</p>
          <SendLink address={`${window.location.origin}${DOORWAY_PATH}`} />
          <CopyableValue value={`${window.location.origin}${DOORWAY_PATH}`} className="text-left text-sm" />
        </>
      )}
      {others.length > 0 && (
        <div className="text-meta text-muted-foreground flex flex-col gap-1">
          <p className="flex flex-wrap gap-x-2">
            {t('install.others')}
            {others.map((installer) => (
              <a
                key={installer.system}
                href={fileAddress(installer.system)}
                download
                onClick={() => setTaken(installer.system)}
                className="text-foreground underline underline-offset-4"
                data-attr="cad-installer-download-other"
              >
                {t(`install.system.${installer.system}`)}
              </a>
            ))}
          </p>
          {taken !== null && takenHere === null && (
            <p role="status" className="text-foreground">
              {t('install.takenElsewhere')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** The phone's own way to send something, or an e-mail where the browser has none. */
function SendLink({ address }: { address: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const label = (
    <>
      <Send aria-hidden />
      {t('install.send')}
    </>
  )
  if (typeof navigator.share === 'function')
    return (
      <Button type="button" size="lg" onClick={() => void navigator.share({ title: nameOf('doorway'), url: address }).catch(() => undefined)} data-attr="cad-installer-send">
        {label}
      </Button>
    )
  return (
    <Button asChild size="lg" data-attr="cad-installer-send">
      <a href={`mailto:?subject=${encodeURIComponent(nameOf('doorway'))}&body=${encodeURIComponent(address)}`} data-attr="cad-installer-send">
        {label}
      </a>
    </Button>
  )
}

function Choices({
  installers,
  asks,
  onTake,
}: {
  installers: readonly CadInstaller[]
  asks: boolean
  onTake: (installer: CadInstaller) => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div className="flex flex-col gap-3">
      {asks && <p className="font-medium text-pretty">{t('install.which')}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {installers.map((installer) => (
          <Button key={installer.system} asChild size="lg" variant={installers.length === 1 ? 'default' : 'secondary'} className="max-w-full" data-attr="cad-installer-download">
            <a href={fileAddress(installer.system)} download onClick={() => onTake(installer)} data-attr="cad-installer-download">
              <Download aria-hidden />
              {t('install.action', { system: t(`install.system.${installer.system}`) })}
            </a>
          </Button>
        ))}
        <span className="text-meta text-muted-foreground">{t('setup.versions')}</span>
      </div>
    </div>
  )
}

/** Once the file is taken, the first step is the one to do now, and shows what the file looks like. */
function Steps({ first, started }: { first: CadInstaller | null; started: boolean }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <ol className="flex flex-col gap-3">
      <Step number={1} now={started}>
        {t(started ? 'install.now' : 'install.stepOpen')}
        {started && first && (
          <span className="bg-desk rounded-control mt-2 flex w-fit max-w-full items-center gap-2 px-3 py-2" data-testid="cad-file-taken">
            <FileDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="min-w-0 [overflow-wrap:anywhere]">{first.fileName}</span>
          </span>
        )}
        {first && !first.signed && (
          <div className="mt-3 mb-4">
            <InstallerWarning installer={first} />
          </div>
        )}
        <span className="mt-1 block">{t('install.stepInstall')}</span>
        <Aside>{t('install.whileOpen')}</Aside>
        <Aside>{t('install.tapir')}</Aside>
        {started && first && <Aside>{t(`install.asks.${first.system}`)}</Aside>}
      </Step>
      <Step number={2}>{t('install.stepStart')}</Step>
      <Step number={3}>{t('install.stepSignIn')}</Step>
    </ol>
  )
}

const Aside = ({ children }: { children: ReactNode }): JSX.Element => <span className="text-muted-foreground mt-1 block">{children}</span>
