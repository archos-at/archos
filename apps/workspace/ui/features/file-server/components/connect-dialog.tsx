'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Check, ChevronDown, Download } from 'lucide-react'
import { listFileServers } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerInstaller, FileServersView, FileServerView } from '@/lib/file-server/wire'
import { formatTimeOfDay } from '@/lib/format'
import { useConnectCode } from '../hooks/use-connect-code'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { installerFor, installLine, isServerKind, kindOfThisMachine, opensByDoubleClick, SERVER_KINDS, type ServerKind } from '../lib/installer'
import { knownServers, newlyConnected } from '../lib/new-server'
import { CopyLine } from './copy-line'
import { Step } from './step'

const ASK_EVERY_MS = 3_000

export interface ConnectDialogProps {
  open: boolean
  /** What was connected when the window opened: whatever comes on top is the one it waits for. */
  before: FileServersView
  onOpenChange: (open: boolean) => void
  onConnected: (now: FileServersView) => void
  onMatch: (server: FileServerView) => void
}

export function ConnectDialog({ open, before, onOpenChange, onConnected, onMatch }: ConnectDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [connected, setConnected] = useState<FileServerView | null>(null)
  const matching = useRef(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="file-server-connect"
        onCloseAutoFocus={(event) => {
          if (matching.current) event.preventDefault()
        }}
      >
        {connected ? (
          <Connected
            server={connected}
            onMatch={() => {
              matching.current = true
              onOpenChange(false)
              onMatch(connected)
            }}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('connect.title')}</DialogTitle>
              <DialogDescription>{t('connect.description')}</DialogDescription>
            </DialogHeader>
            <ConnectSteps
              before={before}
              onConnected={(server, now) => {
                setConnected(server)
                onConnected(now)
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Connected({ server, onMatch }: { server: FileServerView; onMatch: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => next.current?.focus(), [])
  return (
    <div className="flex flex-col gap-6" data-testid="file-server-connected">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 pr-8 leading-snug [overflow-wrap:anywhere]">
          <Check className="text-success size-5 shrink-0" aria-hidden />
          <span role="status">{t('connect.connected', { name: server.name })}</span>
        </DialogTitle>
        <DialogDescription>{t('connect.nowMatch')}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button ref={next} type="button" onClick={onMatch} data-attr="file-server-match" data-testid="file-server-match">
          {t('connect.toMatching')}
        </Button>
      </DialogFooter>
    </div>
  )
}

function ConnectSteps({ before, onConnected }: { before: FileServersView; onConnected: (server: FileServerView, now: FileServersView) => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [known] = useState(() => knownServers(before.servers))
  const { data, problem, reload } = useLoaded('waiting', listFileServers, { everyMs: ASK_EVERY_MS })
  useOfficeEvents(reload)
  const arrived = data && newlyConnected(data.servers, known)
  const tell = useRef(onConnected)
  useEffect(() => {
    tell.current = onConnected
  })
  useEffect(() => {
    if (arrived && data) tell.current(arrived, data)
  }, [arrived, data])

  return (
    <ol className="flex flex-col gap-6">
      <Step number={1} title={t('connect.steps.install')}>
        <InstallStep installers={(data ?? before).installers} />
      </Step>
      <Step number={2} title={t('connect.steps.code')}>
        <CodeStep />
      </Step>
      <Step number={3} title={t('connect.steps.wait')} now>
        <p role="status" className="text-muted-foreground flex items-start gap-2" data-testid="file-server-waiting">
          <Spinner size="sm" className="mt-0.5 shrink-0" aria-hidden />
          {t(problem ? 'connect.waitingError' : 'connect.waiting')}
        </p>
      </Step>
    </ol>
  )
}

function InstallStep({ installers }: { installers: readonly FileServerInstaller[] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [kind, setKind] = useState<ServerKind>(() => kindOfThisMachine(navigator.userAgent))
  const [taken, setTaken] = useState<ServerKind | null>(null)
  const installer = installerFor(kind, installers)
  const command = installer && installLine(kind, installer)
  const line = command && (
    <CopyLine text={command} label={t('connect.copyCommand')} copied={t('connect.commandCopied')} data-attr="file-server-line-copy" />
  )
  return (
    <>
      <ToggleGroup type="single" segmented size="sm" value={kind} onValueChange={(next) => isServerKind(next) && setKind(next)} aria-label={t('connect.system')}>
        {SERVER_KINDS.map((one) => (
          <ToggleGroupItem key={one} value={one} data-testid={`file-server-kind-${one}`}>
            {t(`connect.systems.${one}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {!installer ? (
        <p className="text-muted-foreground" data-testid="file-server-not-offered">
          {t('connect.notOffered', { system: t(`connect.systems.${kind}`) })}
        </p>
      ) : opensByDoubleClick(kind) || !line ? (
        <>
          <Button asChild className="self-start" data-attr="file-server-download">
            <a href={installer.href} download onClick={() => setTaken(kind)} data-attr="file-server-download" data-testid="file-server-download">
              {taken === kind ? <Check aria-hidden /> : <Download aria-hidden />}
              {t('connect.download', { system: t(`connect.systems.${kind}`) })}
            </a>
          </Button>
          <p className="text-muted-foreground" role="status">
            {t(taken === kind || !opensByDoubleClick(kind) ? 'connect.downloaded' : `connect.installHint.${kind}`)}
          </p>
          {line && <Collapsible>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="group/line text-muted-foreground -ml-3.5" data-attr="file-server-line-show" data-testid="file-server-line-show">
                <ChevronDown className="duration-quick transition-transform ease-out group-data-[state=open]/line:rotate-180 motion-reduce:transition-none" aria-hidden />
                {t('connect.commandFor')}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1">{line}</CollapsibleContent>
          </Collapsible>}
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{t(`connect.installHint.${kind}`)}</p>
          {line}
        </>
      )}
      <p className="text-muted-foreground">{t('connect.chosenThere')}</p>
    </>
  )
}

function CodeStep(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { code, state, renew } = useConnectCode()
  if (state === 'making') return <Skeleton className="h-10 w-full" />
  if (state === 'failed') return <LoadError title={t('connect.codeError')} onRetry={renew} />
  if (state === 'expired' || !code) {
    return (
      <div className="flex flex-wrap items-center gap-3" role="status" data-testid="file-server-code-expired">
        <p className="text-muted-foreground">{t('connect.codeExpired')}</p>
        <Button type="button" variant="secondary" size="sm" onClick={renew} data-attr="file-server-code-renew">
          {t('connect.newCode')}
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      <CopyLine text={code.code} label={t('connect.copyCode')} copied={t('connect.codeCopied')} large data-attr="file-server-code-copy" />
      <p className="text-meta text-muted-foreground">{t('connect.codeHolds', { time: formatTimeOfDay(code.expiresAt, locale) })}</p>
    </div>
  )
}
