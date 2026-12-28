'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Check } from 'lucide-react'
import { listFileServers } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServersView, FileServerView } from '@/lib/file-server/wire'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { hostsAsked, kindsOffered, likelyServer } from '../lib/installer'
import { knownServers, newlyConnected } from '../lib/new-server'
import { DownloadButton, type DownloadButtonProps } from './download-button'
import { OtherWays } from './other-ways'

const ASK_EVERY_MS = 3_000
const TIME_TO_READ_MS = 1_100

export interface ConnectDialogProps {
  open: boolean
  /** What was connected when the window opened: whatever comes on top is the one it waits for. */
  before: FileServersView
  onClose: () => void
  /** The page behind takes it up at once: it is what the window gives way to. */
  onConnected: (now: FileServersView) => void
  onArrived: (server: FileServerView) => void
}

export function ConnectDialog({ open, before, onClose, onConnected, onArrived }: ConnectDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [likely] = useState(() => likelyServer(navigator.userAgent, before.installers))
  const [others, setOthers] = useState(!likely)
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
  const offered = kindsOffered(before).length > 0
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
          <DialogDescription>{t(!offered ? 'connect.notOffered' : others ? 'connect.othersDescription' : 'connect.description')}</DialogDescription>
        </DialogHeader>
        {offered && (
          <>
            {likely?.href && !others ? <Likely system={likely.system} href={likely.href} onOther={() => setOthers(true)} /> : <OtherWays offer={before} first={likely?.system ?? kindsOffered(before)[0]!} />}
            <Waiting
              before={before}
              arrived={arrived}
              onConnected={(server, now) => {
                setArrived(server)
                onConnected(now)
              }}
            />
            <p className="text-meta text-muted-foreground border-t pt-4 text-pretty" data-testid="file-server-for-it">
              {t('connect.forIt', { hosts: hostsAsked(window.location.origin, before.installers).join(t('connect.and')) })}
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Likely({ onOther, ...program }: DownloadButtonProps & { onOther: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div className="flex flex-col gap-2">
      <DownloadButton {...program} />
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground self-center" onClick={onOther} data-attr="file-server-other-way" data-testid="file-server-other-way">
        {t('connect.otherWay')}
      </Button>
    </div>
  )
}

interface WaitingProps {
  before: FileServersView
  arrived: FileServerView | null
  onConnected: (server: FileServerView, now: FileServersView) => void
}

function Waiting({ before, arrived, onConnected }: WaitingProps): JSX.Element {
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
    <p role="status" className="flex items-center justify-center gap-2 text-sm" data-testid="file-server-waiting">
      {arrived ? <Check className="text-success size-4 shrink-0" aria-hidden /> : <Spinner size="sm" className="shrink-0" aria-hidden />}
      {arrived ? (
        <span className="arrives font-medium" data-testid="file-server-arrived">
          {t('connect.connected', { name: arrived.name })}
        </span>
      ) : (
        <span className="text-muted-foreground">{t(problem ? 'connect.waitingError' : 'connect.waiting')}</span>
      )}
    </p>
  )
}
