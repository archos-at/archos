'use client'

import type { JSX } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller, CadSystem } from '@/lib/cad/wire'
import { useThisComputer } from '../hooks/use-this-computer'

const addressOf = (system: CadSystem): string => `/api/cad/installer/${system}`

/** One button with the file for the computer the person sits at; the others stay within reach. */
export function InstallerOffer({ installers }: { installers: CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy, 'install')
  const computer = useThisComputer()
  const fitting = installers.find((installer) => installer.system === computer)
  const others = installers.filter((installer) => installer !== fitting)
  return (
    <div className="flex flex-col items-start gap-4" data-testid="cad-installer">
      {fitting ? (
        <>
          <Button asChild size="lg" className="max-w-full" data-attr="cad-installer-download">
            <a href={addressOf(fitting.system)} download>
              <Download aria-hidden />
              {t('action')}
            </a>
          </Button>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-pretty">
            <li>
              {t('stepOpen')}
              {!fitting.signed && (
                <span className="text-muted-foreground block">{t(`warning.${fitting.system}`)}</span>
              )}
            </li>
            <li>{t('stepStart')}</li>
            <li>{t('stepSignIn')}</li>
          </ol>
        </>
      ) : (
        computer !== null && <p className="text-sm text-pretty">{t('elsewhere')}</p>
      )}
      {computer !== null && others.length > 0 && (
        <p className="text-meta text-muted-foreground flex flex-wrap gap-x-2">
          {t('others')}
          {others.map(({ system }) => (
            <a
              key={system}
              href={addressOf(system)}
              download
              className="text-foreground underline underline-offset-4"
              data-attr="cad-installer-download-other"
            >
              {t(`system.${system}`)}
            </a>
          ))}
        </p>
      )}
    </div>
  )
}
