'use client'

import { useState, type JSX } from 'react'
import { Download } from 'lucide-react'
import { ReceiptGlyph } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerPlatform } from '@/lib/file-server/wire'

export interface DownloadButtonProps {
  system: FileServerPlatform
  href: string
}

export function DownloadButton({ system, href }: DownloadButtonProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [taken, setTaken] = useState(false)
  return (
    <Button asChild size="lg" className="w-full" onClick={() => setTaken(true)} data-attr="file-server-download" data-testid="file-server-download">
      <a href={href} download>
        <ReceiptGlyph done={taken}>
          <Download aria-hidden />
        </ReceiptGlyph>
        {t(`connect.download.${system}`)}
      </a>
    </Button>
  )
}
