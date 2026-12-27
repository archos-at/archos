'use client'

import type { JSX } from 'react'
import { ArrowRight } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller, CadSystem } from '@/lib/cad/setup-wire'
import { cn } from '@/lib/utils'

const WINDOW: Readonly<Record<CadSystem, string>> = {
  windows: 'bg-info text-background',
  macos: 'bg-desk text-foreground',
}
const AS_LINK = 'underline underline-offset-4'
const AS_BUTTON = 'self-start border border-current px-2 py-1'
const PRESSES: Readonly<Record<CadSystem, Readonly<Record<'first' | 'second', string>>>> = {
  windows: { first: AS_LINK, second: AS_BUTTON },
  macos: { first: AS_BUTTON, second: AS_BUTTON },
}

/** What the system shows before it opens a file without a signature, drawn so that nobody is startled by it. */
export function InstallerWarning({
  installer: { system, signed },
  checked = false,
}: {
  installer: CadInstaller
  /** The reader has the text with the checksum beside this. */
  checked?: boolean
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (signed) return null
  const drawn = (press: 'first' | 'second'): JSX.Element => (
    <div className={cn('rounded-control flex min-w-0 flex-1 flex-col gap-3 p-3 text-xs @sm:min-h-28', WINDOW[system])}>
      <p className="text-pretty">{t(`install.warning.${system}.${press}.shows`)}</p>
      <p className={cn('mt-auto font-medium', PRESSES[system][press])}>{t(`install.warning.${system}.${press}.press`)}</p>
    </div>
  )
  const order = t(`install.warning.${system}.order`, {
    first: t(`install.warning.${system}.first.press`),
    second: t(`install.warning.${system}.second.press`),
  })
  return (
    <figure className="@container flex w-full max-w-md flex-col gap-2 text-sm" data-testid="cad-installer-warning">
      <figcaption className="text-pretty">{t(`install.warning.${system}.lead`)}</figcaption>
      <div role="img" aria-label={order} className="flex flex-col gap-1.5 @sm:flex-row">
        {drawn('first')}
        <ArrowRight className="text-muted-foreground size-4 shrink-0 rotate-90 self-center @sm:rotate-0" aria-hidden />
        {drawn('second')}
      </div>
      <p className="text-muted-foreground text-pretty">
        {[t('install.warning.ours'), checked && t('install.warning.checksum'), t('install.warning.antivirus')].filter(Boolean).join(' ')}
      </p>
    </figure>
  )
}
