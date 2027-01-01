'use client'

import { useRef, type JSX, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerInstaller, FileServerOffer } from '@/lib/file-server/wire'
import { composeText, type ComposeNotes } from '../lib/compose'
import { installLine, isServerKind, kindsOffered, type Entrance, type ServerKind } from '../lib/installer'
import { CopyLine } from './copy-line'
import { DownloadButton } from './download-button'

export interface OtherWaysProps {
  offer: FileServerOffer
  kind: ServerKind
  onKind: (kind: ServerKind) => void
  code: string | null
  /** Where there is a session, a download makes a code of its own. */
  downloadsWithCode?: boolean
  downloadFailed?: boolean
  onRetry?: (() => void) | null
  onTaken: (what: 'program' | 'line') => void
}

export function OtherWays({ offer, kind, onKind, code, downloadsWithCode = false, downloadFailed = false, onRetry, onTaken }: OtherWaysProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const frame = useRef<HTMLDivElement>(null)
  useHeightGlide(frame, `${kind} ${code !== null}`)
  const installer = offer.installers.find(({ system }) => system === kind)
  const notes: ComposeNotes = { user: t('connect.nasNotes.user'), group: t('connect.nasNotes.group'), hide: t('connect.nasNotes.hide'), folders: t('connect.nasNotes.folders') }
  return (
    <div ref={frame} className="flex flex-col gap-4 text-sm">
      <ToggleGroup type="single" segmented size="sm" className="w-full" value={kind} onValueChange={(next) => isServerKind(next) && onKind(next)} aria-label={t('connect.system')}>
        {kindsOffered(offer).map((one) => (
          <ToggleGroupItem key={one} value={one} className="flex-1" data-testid={`file-server-kind-${one}`}>
            {t(`connect.systems.${one}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {installer?.href && (
        <DownloadButton key={kind} installer={installer} code={downloadsWithCode ? (code ?? undefined) : undefined} onTaken={() => onTaken('program')} />
      )}
      <InsteadOfDownload folds={downloadsWithCode && Boolean(installer?.href)} open={downloadFailed}>
        {code ? (
          <Pasted kind={kind} text={textFor(offer.containerImage, installer, { code, workspace: window.location.origin }, notes)} code={installer?.href ? code : null} onCopied={() => onTaken('line')} />
        ) : onRetry ? (
          <LoadError title={t('connect.codeError')} onRetry={onRetry} />
        ) : (
          <Skeleton className="h-24 w-full" />
        )}
      </InsteadOfDownload>
    </div>
  )
}

function InsteadOfDownload({ folds, open, children }: { folds: boolean; open: boolean; children: ReactNode }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  if (!folds) return <>{children}</>
  return (
    <Collapsible defaultOpen={open} className="flex flex-col gap-4">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground group -my-2 self-center" data-attr="file-server-by-line" data-testid="file-server-by-line">
          {t('connect.byLine')}
          <ChevronDown className="duration-quick transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-4">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function textFor(image: string | null, installer: FileServerInstaller | undefined, entrance: Entrance, notes: ComposeNotes): string | null {
  if (installer) return installer.script && installLine(installer.system, installer.script, entrance)
  return image && composeText(image, entrance, notes)
}

/** The code by itself is for a program that was opened without its name. */
function Pasted({ kind, text, code, onCopied }: { kind: ServerKind; text: string | null; code: string | null; onCopied: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      {text && (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-pretty">{t(`connect.pasteHint.${kind}`)}</p>
          <CopyLine text={text} label={t('connect.copyCommand')} copied={t('connect.commandCopied')} look={kind === 'nas' ? 'lines' : 'line'} onCopied={onCopied} data-attr="file-server-line-copy" />
        </div>
      )}
      {code && (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground">{t('connect.codeAsked')}</p>
          <CopyLine text={code} label={t('connect.copyCode')} copied={t('connect.codeCopied')} look="code" onCopied={onCopied} data-attr="file-server-code-copy" />
        </div>
      )}
    </>
  )
}
