'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerInstaller, FileServerOffer } from '@/lib/file-server/wire'
import { useConnectCode } from '../hooks/use-connect-code'
import { composeText } from '../lib/compose'
import { installLine, isServerKind, kindsOffered, type Entrance, type ServerKind } from '../lib/installer'
import { CopyLine } from './copy-line'
import { DownloadButton } from './download-button'

export interface OtherWaysProps {
  offer: FileServerOffer
  first: ServerKind
}

/** For whoever would rather paste than click, and for a server that is not the one the button is for. */
export function OtherWays({ offer, first }: OtherWaysProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [kind, setKind] = useState<ServerKind>(first)
  const { code, failed, retry } = useConnectCode()
  const installer = offer.installers.find(({ system }) => system === kind)
  const systems = useRef<HTMLDivElement>(null)
  useEffect(() => systems.current?.querySelector<HTMLElement>('[data-state=on]')?.focus(), [])
  return (
    <div className="arrives flex flex-col gap-4 text-sm">
      <ToggleGroup ref={systems} type="single" segmented size="sm" className="w-full" value={kind} onValueChange={(next) => isServerKind(next) && setKind(next)} aria-label={t('connect.system')}>
        {kindsOffered(offer).map((one) => (
          <ToggleGroupItem key={one} value={one} className="flex-1" data-testid={`file-server-kind-${one}`}>
            {t(`connect.systems.${one}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {installer?.href && <DownloadButton key={kind} system={installer.system} href={installer.href} />}
      {code ? <Pasted kind={kind} text={textFor(offer.containerImage, installer, { code, workspace: window.location.origin })} code={installer?.href ? code : null} /> : failed ? <LoadError title={t('connect.codeError')} onRetry={retry} /> : <Skeleton className="h-24 w-full" />}
    </div>
  )
}

function textFor(image: string | null, installer: FileServerInstaller | undefined, entrance: Entrance): string | null {
  if (installer) return installer.script && installLine(installer.system, installer.script, entrance)
  return image && composeText(image, entrance)
}

/** The code by itself is for a program that was opened without its name. */
function Pasted({ kind, text, code }: { kind: ServerKind; text: string | null; code: string | null }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      {text && (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-pretty">{t(`connect.pasteHint.${kind}`)}</p>
          <CopyLine text={text} label={t('connect.copyCommand')} copied={t('connect.commandCopied')} look={kind === 'nas' ? 'lines' : 'line'} data-attr="file-server-line-copy" />
        </div>
      )}
      {code && (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground">{t('connect.codeAsked')}</p>
          <CopyLine text={code} label={t('connect.copyCode')} copied={t('connect.codeCopied')} look="code" data-attr="file-server-code-copy" />
        </div>
      )}
    </>
  )
}
