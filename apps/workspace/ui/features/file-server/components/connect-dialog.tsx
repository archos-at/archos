'use client'

import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { Check, ChevronDown, Link, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { listFileServers } from '@/adapters/api/file-server-client'
import { ReceiptGlyph } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServersView, FileServerView } from '@/lib/file-server/wire'
import { useConnectCode } from '../hooks/use-connect-code'
import { useInvitationLink } from '../hooks/use-invitation-link'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { hostsReached, listed } from '../lib/hosts'
import { kindsOffered, likelyServer, type ServerKind } from '../lib/installer'
import { knownServers, newlyConnected } from '../lib/new-server'
import { CopyLine } from './copy-line'
import { DownloadButton } from './download-button'
import { OtherWays } from './other-ways'

const ASK_EVERY_MS = 3_000
const TIME_TO_READ_MS = 1_100

/** What somebody has in hand to connect a server with. Until then there is nothing to wait for. */
type Taken = 'program' | 'link' | 'mail' | 'line'

export interface ConnectDialogProps {
  open: boolean
  /** What was connected when the window opened: whatever comes on top is the one it waits for. */
  before: FileServersView
  onClose: () => void
  onConnected: (now: FileServersView) => void
  onArrived: (server: FileServerView) => void
}

export function ConnectDialog({ open, before, onClose, onConnected, onArrived }: ConnectDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [likely] = useState(() => likelyServer(navigator.userAgent, before.installers))
  const [taken, setTaken] = useState<Taken | null>(null)
  const [arrived, setArrived] = useState<FileServerView | null>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!arrived) return
    const timer = setTimeout(() => close.current(), TIME_TO_READ_MS)
    return () => clearTimeout(timer)
  }, [arrived])
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="gap-6 sm:max-w-md"
        data-testid="file-server-connect"
        onCloseAutoFocus={(event) => {
          if (!arrived) return
          event.preventDefault()
          onArrived(arrived)
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('connect.title')}</DialogTitle>
          <DialogDescription>{t('connect.description')}</DialogDescription>
        </DialogHeader>
        <Invite onTaken={setTaken} />
        {likely?.href && (
          <Way title={t('connect.here.title')} hint={t('connect.here.hint')}>
            <DownloadButton second installer={likely} onTaken={() => setTaken('program')} />
          </Way>
        )}
        <ForTheirIt offer={before} above={likely?.href ? likely.system : undefined} onTaken={setTaken} />
        <Waiting
          before={before}
          taken={taken}
          arrived={arrived}
          onConnected={(server, now) => {
            setArrived(server)
            onConnected(now)
          }}
        />
        <p className="text-meta text-muted-foreground border-t pt-4 text-pretty" data-testid="file-server-travels">
          {t('connect.travels')}
        </p>
      </DialogContent>
    </Dialog>
  )
}

function Way({ title, hint, children }: { title: string; hint: string; children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-medium">{title}</h3>
        <p className="text-muted-foreground text-pretty">{hint}</p>
      </div>
      {children}
    </section>
  )
}

function openMail(subject: string, body: string): void {
  const mail = document.createElement('a')
  mail.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  mail.click()
}

function Invite({ onTaken }: { onTaken: (what: Taken) => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { link, busy, copy, make } = useInvitationLink()
  const [done, setDone] = useState(false)
  const press = async (): Promise<void> => {
    const outcome = await copy()
    setDone(outcome === 'copied')
    if (outcome === 'copied') onTaken('link')
    else toast.error(t(outcome === 'not_made' ? 'connect.someone.notMade' : 'connect.copyFailed'))
  }
  const write = async (): Promise<void> => {
    const made = await make()
    if (made === null) return void toast.error(t('connect.someone.notMade'))
    openMail(t('connect.someone.mail.subject'), t('connect.someone.mail.body', { link: made }))
    onTaken('mail')
  }
  return (
    <Way title={t('connect.someone.title')} hint={t('connect.someone.hint')}>
      <div className="flex gap-2 max-sm:flex-col">
        <Button type="button" size="lg" className="flex-1" disabled={busy} onClick={() => void press()} data-attr="file-server-invitation-copy" data-testid="file-server-invitation-copy">
          <ReceiptGlyph done={done}>
            <Link aria-hidden />
          </ReceiptGlyph>
          {t(done ? 'connect.someone.copied' : 'connect.someone.copy')}
        </Button>
        <Button type="button" size="lg" variant="secondary" className="flex-1" disabled={busy} onClick={() => void write()} data-attr="file-server-invitation-mail" data-testid="file-server-invitation-mail">
          <Mail aria-hidden />
          {t('connect.someone.mail.write')}
        </Button>
      </div>
      {link && <CopyLine text={link} label={t('connect.someone.copy')} copied={t('connect.commandCopied')} onCopied={() => onTaken('link')} data-attr="file-server-invitation-line-copy" />}
    </Way>
  )
}

function ForTheirIt({ offer, above, onTaken }: { offer: FileServersView; above?: ServerKind; onTaken: (what: Taken) => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Collapsible defaultOpen={!above} className="flex flex-col gap-4">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground group -my-2 self-center" data-attr="file-server-other-way" data-testid="file-server-other-way">
          {t('connect.otherWay')}
          <ChevronDown className="duration-quick transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Systems offer={offer} above={above} onTaken={onTaken} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Mounted once it is opened: the code in its line is made only then. */
function Systems({ offer, above, onTaken }: { offer: FileServersView; above?: ServerKind; onTaken: (what: Taken) => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [kind, setKind] = useState<ServerKind>(above ?? kindsOffered(offer)[0])
  const { code, failed, retry } = useConnectCode()
  return (
    <div className="flex flex-col gap-4">
      <OtherWays offer={offer} kind={kind} onKind={setKind} code={code} shownAbove={above} onRetry={failed ? retry : null} onTaken={onTaken} />
      <p className="text-meta text-muted-foreground text-pretty" data-testid="file-server-for-it">
        {t('connect.ports', { hosts: listed(hostsReached(window.location.origin, offer, kind), locale) })}
      </p>
    </div>
  )
}

interface WaitingProps {
  before: FileServersView
  taken: Taken | null
  arrived: FileServerView | null
  onConnected: (server: FileServerView, now: FileServersView) => void
}

function Waiting({ before, taken, arrived, onConnected }: WaitingProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [known] = useState(() => knownServers(before.servers))
  const { data, problem, reload } = useLoaded('waiting', listFileServers, { everyMs: ASK_EVERY_MS })
  useOfficeEvents(reload)
  const tell = useRef(onConnected)
  useEffect(() => {
    tell.current = onConnected
  })
  useEffect(() => {
    const found = data && !arrived && newlyConnected(data.servers, known)
    if (found) tell.current(found, data)
  }, [data, arrived, known])
  return (
    <p role="status" className="flex items-start gap-2 text-sm empty:hidden" data-testid="file-server-waiting">
      {arrived ? (
        <>
          <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="arrives font-medium" data-testid="file-server-arrived">
            {t('connect.connected', { name: arrived.name })}
          </span>
        </>
      ) : taken ? (
        <>
          {taken !== 'link' && taken !== 'mail' && <Spinner size="sm" className="mt-0.5 shrink-0" aria-hidden />}
          <span className="arrives text-pretty">{t(problem ? 'connect.waitingError' : `connect.taken.${taken}`)}</span>
        </>
      ) : null}
    </p>
  )
}
