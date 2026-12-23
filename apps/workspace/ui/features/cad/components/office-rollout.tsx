'use client'

import { useRef, useState, type JSX } from 'react'
import Link from 'next/link'
import { Check, Copy, Download, Laptop } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller, CadSystem } from '@/lib/cad/setup-wire'
import { usePublicSiteUrl } from '@/shared/context'
import { publicSiteLink } from '@/shared/public-site'
import { OFFICE_CAD_PATH } from '../lib/office'
import { fileAddress, rolloutText } from '../lib/office-rollout'

/** For the person who looks after the office: the file, and one text their IT can work from. */
export function OfficeRollout({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const text = useRef<HTMLPreElement>(null)
  const [taken, setTaken] = useState<readonly CadSystem[]>([])
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null)
  const written = rolloutText(installers, typeof window === 'undefined' ? '' : window.location.origin, t)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(written)
      setCopied('yes')
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current)
      setCopied('refused')
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="cad-rollout">
      <BeforeAllowing />
      <p className="text-muted-foreground text-sm text-pretty">{t('install.office.body')}</p>
      <div className="flex flex-wrap gap-2">
        {installers.map(({ system }) => (
          <Button key={system} asChild variant="secondary" size="sm" data-attr="cad-rollout-file">
            <a href={fileAddress(system)} download onClick={() => setTaken((before) => [...before, system])} data-attr="cad-rollout-file">
              {taken.includes(system) ? <Check aria-hidden /> : <Download aria-hidden />}
              {t('install.office.file', { system: t(`install.system.${system}`) })}
            </a>
          </Button>
        ))}
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()} data-attr="cad-rollout-copy">
          {copied === 'yes' ? <Check aria-hidden /> : <Copy aria-hidden />}
          {t('install.office.copy')}
        </Button>
      </div>
      <div role="status" className="flex min-h-5 flex-col gap-1 text-sm">
        {taken.length > 0 && <p>{t('install.taken')}</p>}
        {copied && <p>{t(copied === 'yes' ? 'install.office.copied' : 'install.office.notCopied')}</p>}
      </div>
      <pre
        ref={text}
        tabIndex={0}
        aria-label={t('install.office.text.title')}
        className="bg-desk rounded-surface text-meta max-h-64 overflow-y-auto p-3 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]"
        data-testid="cad-rollout-text"
        suppressHydrationWarning
      >
        {written}
      </pre>
    </div>
  )
}

const LINK = 'text-foreground underline underline-offset-4'

/** What the person who has to say yes for the office wants answered first. */
function BeforeAllowing(): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const security = publicSiteLink(usePublicSiteUrl(), 'security', locale)
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="cad-rollout-before">
      <p className="font-medium">{t('install.office.first')}</p>
      <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-4 text-pretty">
        <li>{t('install.office.changes')}</li>
        <li>
          {t('install.office.copies')}{' '}
          <Link href={OFFICE_CAD_PATH} className={LINK} data-attr="cad-rollout-copies">
            {t('install.office.copiesMore')}
          </Link>
        </li>
        {security && (
          <li>
            <a href={security} target="_blank" rel="noopener" className={LINK} data-attr="cad-rollout-security">
              {t('install.office.security')}
            </a>
          </li>
        )}
      </ul>
    </div>
  )
}

/** Where the person who looks after the office looks for it first: among the office's own settings. */
export function OfficeRolloutCard({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <Card data-testid="cad-rollout-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {t('setup.title')}
        </CardTitle>
        <CardDescription>{t('install.office.card')}</CardDescription>
      </CardHeader>
      <CardContent>
        <OfficeRollout installers={installers} />
      </CardContent>
    </Card>
  )
}
