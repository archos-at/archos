'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Check, ChevronDown, Mail } from 'lucide-react'
import { ApiRequestError } from '@/adapters/api/api-error'
import { readInvitation } from '@/adapters/api/file-server-client'
import { Logo } from '@/components/brand/logo'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { LoadError } from '@/components/ui/load-error'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { OPERATOR } from '@/lib/brand'
import { LINK_USED, type FileServerInvitation } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import { codeInFragment } from '@/shared/navigation/connect-server-href'
import { useLoaded } from '../hooks/use-loaded'
import { kindsOffered, likelyServer, type ServerKind } from '../lib/installer'
import { hostsReached, listed } from '../lib/hosts'
import { openMail } from '../lib/mail'
import { OtherWays } from './other-ways'
import { KeptList } from './what-is-kept'

function onFragment(changed: () => void): () => void {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}

/** The page of a link for whoever looks after the server, who often has no account. */
export function ConnectByLink({ downloadFailed }: { downloadFailed: boolean }): JSX.Element {
  const code = useSyncExternalStore(onFragment, () => codeInFragment(window.location.hash), () => undefined)
  return (
    <main id="main-content" className="bg-muted flex min-h-dvh flex-col items-center p-4 sm:p-8" data-testid="connect-by-link">
      <div className="my-auto flex w-full max-w-xl flex-col gap-6">
        <Logo size="small" className="self-center" />
        {code === undefined ? <Checking /> : code ? <Invited key={code} code={code} downloadFailed={downloadFailed} /> : <Refused incomplete />}
      </div>
    </main>
  )
}

function Panel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Card>
      <CardContent className="flex flex-col gap-6">{children}</CardContent>
    </Card>
  )
}

function Checking(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Panel>
      <Skeleton role="status" aria-label={t('connect.invited.loading')} className="h-48 w-full" />
    </Panel>
  )
}

function Refused({ incomplete = false }: { incomplete?: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Panel>
      <div className="flex flex-col gap-2" data-testid="connect-by-link-refused">
        <h1 className={PAGE_TITLE_CLASS}>{t(incomplete ? 'connect.invited.incompleteTitle' : 'connect.invited.refusedTitle')}</h1>
        <p className="text-muted-foreground text-sm text-pretty">{t(incomplete ? 'connect.invited.incomplete' : 'connect.invited.refused')}</p>
      </div>
    </Panel>
  )
}

function Done(): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Panel>
      <div className="flex flex-col gap-2" role="status" data-testid="connect-by-link-done">
        <h1 className={PAGE_TITLE_CLASS}>
          <Check className="text-success mr-2 inline size-6 align-[-0.15em]" aria-hidden />
          {t('connect.invited.doneTitle')}
        </h1>
        <p className="text-muted-foreground text-sm text-pretty">{t('connect.invited.done')}</p>
      </div>
    </Panel>
  )
}

const LOOK_AGAIN_AFTER_MS = 30_000

function useOnReturn(look: () => Promise<void>): void {
  const looked = useRef(0)
  useEffect(() => {
    looked.current = Date.now()
    const returned = (): void => {
      if (document.visibilityState !== 'visible' || Date.now() - looked.current < LOOK_AGAIN_AFTER_MS) return
      looked.current = Date.now()
      void look()
    }
    window.addEventListener('focus', returned)
    document.addEventListener('visibilitychange', returned)
    return () => {
      window.removeEventListener('focus', returned)
      document.removeEventListener('visibilitychange', returned)
    }
  }, [look])
}

function Invited({ code, downloadFailed }: { code: string; downloadFailed: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { data, problem, reload } = useLoaded(code, (signal) => readInvitation(code, signal))
  useOnReturn(reload)
  if (problem instanceof ApiRequestError && problem.reason === LINK_USED) return <Done />
  if (data) return <Invitation code={code} offer={data} downloadFailed={downloadFailed} />
  if (problem instanceof ApiRequestError && problem.status === 401) return <Refused />
  if (!problem) return <Checking />
  return (
    <Panel>
      <LoadError title={t('connect.invited.unread')} onRetry={reload} />
    </Panel>
  )
}

/** The address says more than the name, which anybody chooses for themselves: an address in it is left out. */
const whoOf = ({ name, email }: FileServerInvitation['invitedBy']): string => (name && !name.includes('@') ? `${email} (${name})` : email)

function Invitation({ code, offer, downloadFailed }: { code: string; offer: FileServerInvitation; downloadFailed: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const kinds = kindsOffered(offer)
  const [kind, setKind] = useState<ServerKind | undefined>(() => likelyServer(navigator.userAgent, offer.installers)?.system ?? kinds[0])
  const [opens, setOpens] = useState(false)
  const { locale } = useLocale()
  const { organizationName, invitedBy, expiresAt, installers } = offer
  const lead = kind === 'nas' ? 'nas' : installers.some(({ system, href }) => system === kind && href) ? 'program' : 'line'
  return (
    <>
      <Panel>
        <div className="flex flex-col gap-2">
          <h1 className={PAGE_TITLE_CLASS}>{t('connect.invited.title', { office: organizationName })}</h1>
          <p className="text-sm text-pretty" data-testid="connect-by-link-invited-by">
            {t('connect.invited.invitedBy', { who: whoOf(invitedBy) })}
          </p>
        </div>
        <p className="text-muted-foreground text-sm text-pretty" data-testid="connect-by-link-lead">
          {t(kind ? `connect.invited.lead.${lead}` : 'connect.notOffered')}
        </p>
        <Arrival>
          {downloadFailed && kind && !opens && (
            <p role="alert" className="text-destructive text-sm text-pretty" data-testid="connect-by-link-failed">
              {t('connect.invited.downloadFailed')}
            </p>
          )}
        </Arrival>
        {kind && <OtherWays offer={offer} kind={kind} onKind={setKind} code={code} downloadsWithCode downloadFailed={downloadFailed} onTaken={(what) => setOpens(what === 'program')} />}
        {lead === 'line' && <HandOn office={organizationName} />}
        <p role="status" className="text-sm text-pretty empty:hidden" data-testid="connect-by-link-said">
          {opens && t('connect.taken.program')}
        </p>
        <p className="text-meta text-muted-foreground border-t pt-4 text-pretty" data-testid="connect-by-link-valid">
          {t('connect.invited.validUntil', { until: formatDate(expiresAt, locale) })}
        </p>
      </Panel>
      {kind && <Facts kind={kind} hosts={listed(hostsReached(window.location.origin, offer, kind), locale)} />}
    </>
  )
}

function HandOn({ office }: { office: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const write = (): void => openMail({ subject: t('connect.invited.handOn.subject', { office }), body: t('connect.invited.handOn.body', { link: window.location.href }) })
  return (
    <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -my-2 self-center" onClick={write} data-attr="file-server-hand-on" data-testid="file-server-hand-on">
      <Mail aria-hidden />
      {t('connect.invited.handOn.write')}
    </Button>
  )
}

function Facts({ kind, hosts }: { kind: ServerKind; hosts: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const said = (key: string, values?: Record<string, string>): string => t(`connect.invited.${key}`, values)
  const runs = kind === 'nas' ? 'nas' : 'machine'
  const takesSudo = kind === 'linux' || kind === 'macos'
  const facts: [string, ReactNode][] = [
    ['needs', said(`needs.${kind}`)],
    ['files', said('files')],
    ['reads', said('reads')],
    [
      'leaves',
      <>
        {said('leaves')}
        <br />
        <Typed>{said(`log.${kind}`)}</Typed>
      </>,
    ],
    ['keeps', <KeptList key="keeps" />],
    ['network', said(`network.${runs}`, { hosts })],
    ['account', said(`account.${kind}`)],
    [
      'data',
      <>
        <Typed>{said(`data.place.${kind}`)}</Typed>
        <br />
        {said('data.what')}
        {takesSudo && ` ${said('data.person')}`}
      </>,
    ],
    ['updates', said(`updates.${runs}`)],
    ['remove', `${said(`remove.${takesSudo ? 'machine' : kind}`)} ${said('remove.office')}`],
    [
      'behind',
      <>
        {OPERATOR}. <Public href="/legal/imprint">{said('imprint')}</Public>, <Public href="/legal/privacy">{said('privacy')}</Public>
      </>,
    ],
  ]
  return (
    <Collapsible className="flex flex-col px-6 pb-6 text-sm" data-testid="connect-by-link-facts">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground group self-center" data-attr="file-server-facts" data-testid="connect-by-link-facts-open">
          {said('facts')}
          <ChevronDown className="duration-quick transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
      <dl className="flex flex-col gap-4 pt-4">
        {facts.map(([about, answer]) => (
          <div key={about} className="grid gap-x-6 gap-y-0.5 sm:grid-cols-[9rem_1fr]">
            <dt className="font-medium">{said(`about.${about}`)}</dt>
            <dd className="text-muted-foreground text-pretty">{answer}</dd>
          </div>
        ))}
      </dl>
      </CollapsibleContent>
    </Collapsible>
  )
}

const Typed = ({ children }: { children: string }): JSX.Element => <code className="font-mono text-xs [overflow-wrap:anywhere]">{children}</code>

/** In a tab of its own: the code of the link stands in this page's address. */
const Public = ({ href, children }: { href: string; children: string }): JSX.Element => (
  <Link href={href} target="_blank" className="text-foreground underline underline-offset-4">
    {children}
  </Link>
)
