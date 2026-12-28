'use client'

import { useState, type JSX } from 'react'
import { Download } from 'lucide-react'
import { ReceiptGlyph } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerInstaller } from '@/lib/file-server/wire'
import { codeFragment } from '@/shared/navigation/connect-server-href'

export interface DownloadButtonProps {
  installer: FileServerInstaller
  /** Instead of a session. It is sent in a form, never in an address. */
  code?: string
  /** Beside another way that is more likely the right one. */
  second?: boolean
  onTaken?: () => void
}

export function DownloadButton({ installer: { system, href, systemWarns }, code, second = false, onTaken }: DownloadButtonProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const [taken, setTaken] = useState(false)
  const take = (): void => {
    setTaken(true)
    onTaken?.()
  }
  const label = (
    <>
      <ReceiptGlyph done={taken}>
        <Download aria-hidden />
      </ReceiptGlyph>
      {t(`connect.download.${system}`)}
    </>
  )
  const warning = systemWarns && (system === 'windows' || system === 'macos') && (
    <p className="text-meta text-muted-foreground text-pretty" data-testid="file-server-system-warns">
      {t(`connect.warns.${system}`)}
    </p>
  )
  if (!href) return null
  if (code === undefined) {
    return (
      <div className="flex flex-col gap-2">
        <Button asChild variant={second ? 'secondary' : 'default'} size="lg" className="w-full" onClick={take} data-attr="file-server-download" data-testid="file-server-download">
          <a href={href} download>
            {label}
          </a>
        </Button>
        {warning}
      </div>
    )
  }
  return (
    <form method="post" action={`${href}${codeFragment(code)}`} onSubmit={take} className="flex flex-col gap-2">
      <input type="hidden" name="code" value={code} data-ph-no-capture="" />
      <Button type="submit" size="lg" className="w-full" data-attr="file-server-download" data-testid="file-server-download">
        {label}
      </Button>
      {warning}
    </form>
  )
}
