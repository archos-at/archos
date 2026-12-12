'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Download, Forward, Info, ShieldAlert, Timer } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Toggletip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLocale, useTranslations } from '@/i18n'
import { capturePosthog } from '@/lib/analytics/posthog'
import { downloadFetched } from '@/lib/browser-download'
import type { InboundMailView } from '@/lib/inbound-mail/inbound-mail-wire'
import { formatAbsoluteTime, formatCalendarDate } from '@/lib/format'
import type { ForwardedOrigin } from '@/lib/inbound-mail/forwarded'
import { displaySubject } from '@/lib/inbound-mail/subject'
import { cn } from '@/lib/utils'
import { expiryShownInline } from '../lib/evidence'
import { mailClaimOf, senderDisplayName } from '../lib/sender'
import { FactLine, QuietPanel } from './inbound-mail-atoms'
import { SenderPartyLine, type SenderPartyClient } from './sender-party'
import { SenderFlagLines, SenderTrustLine, SenderTrustTechnical, SenderWaitLine } from './sender-trust'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'

export interface MailHeaderProps {
  view: InboundMailView
  forwarded: ForwardedOrigin | null
  originalUrl: string
  now?: number
  mayAskParty?: boolean
  onSenderParty?: () => void
  partyClient?: SenderPartyClient
}

export function MailHeader({ view, forwarded, originalUrl, now, mayAskParty = false, onSenderParty, partyClient }: MailHeaderProps): JSX.Element {
  const t = useTranslations(inboundMailCopy)
  const { locale } = useLocale()
  const [downloading, setDownloading] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const subject = displaySubject(view.subject) ?? view.parts.find((part) => part.kind === 'message')?.filedAs?.name ?? t('row.noSubject')
  const recipients = view.participants.filter((participant) => participant.role !== 'from')
  const expiry = formatCalendarDate(view.expiresAt, locale)
  const expirySoon = expiryShownInline(view, now ?? Date.now())

  const download = async (): Promise<void> => {
    setDownloading(true)
    try {
      const result = await downloadFetched(originalUrl, 'original.eml')
      if (!result.saved) {
        toast.error(result.reason === 'original_not_clean' ? t('refusals.original_not_clean') : t(`refusals.${result.reason === 'gone' ? 'gone' : 'unknown'}`))
      }
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Collapsible
      open={detailsOpen}
      onOpenChange={(open) => {
        setDetailsOpen(open)
        if (open) capturePosthog('inbound_mail_details_opened', { status: view.status, risk_level: view.riskLevel })
      }}
      asChild
    >
      <header className="flex flex-col gap-2" data-testid="mail-header">
        {/* 16px on a phone, under the page's own title, which it must not outrank; 18px on a desk. */}
        <h2 className="text-section font-medium sm:text-pane-title [overflow-wrap:anywhere]" title={view.subject ?? undefined} /* the pane title, 18/26/500; 16/24/500 on a phone */>
          {subject}
        </h2>
        {/* Who on the first line; how far the domain is confirmed, when it arrived and the way to the rest on the second,
            all muted. One line of six facts was the densest on the page, and a date at the far edge was 600px from its
            name (on a phone a line of its own). Both wrap on a phone, never truncate. */}
        <div className="flex flex-col gap-1" data-testid="mail-header-line">
          {view.sender && (
            <span className="text-foreground min-w-0 text-sm [overflow-wrap:anywhere]" data-testid="mail-header-from">
              {senderDisplayName(view.sender)} <span className="text-muted-foreground">{view.sender.address}</span>
            </span>
          )}
          {view.senderParty && (
            <span className="text-xs">
              <SenderPartyLine
                projectId={view.projectId}
                senderParty={view.senderParty}
                mayAsk={mayAskParty && view.status === 'waiting' && !view.projectClosed}
                onAnswered={() => onSenderParty?.()}
                client={partyClient}
              />
            </span>
          )}
          {/* Its clauses apart by the one separator: a dot 4px from each neighbour, as every meta line of the surface. */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
            {/* Trust is never folded away. */}
            {view.sender && <SenderTrustLine sender={view.sender} impersonation={view.impersonation} claim={mailClaimOf(view)} />}
            {/* On a phone the time starts its own line: a dot left at the end of the trust's line read as a fault. */}
            {view.sender && <MetaDot className="max-sm:hidden" />}
            {/* The time and „Details“ keep together, so on a phone „Details“ never stands on a line of its own. */}
            <span className="inline-flex items-center gap-x-1 whitespace-nowrap max-sm:basis-full">
              <time className="text-muted-foreground tabular-nums" dateTime={view.receivedAt} data-testid="mail-header-received">
                {formatAbsoluteTime(view.receivedAt, locale)}
              </time>
              <MetaDot />
              <CollapsibleTrigger
                className="text-muted-foreground hover:text-foreground group/details touch-target inline-flex items-center gap-0.5 rounded-inline outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                data-testid="mail-details-toggle"
              >
                {t('header.details')}
                <ChevronDown className="size-3.5 transition-transform duration-quick group-data-[state=open]/details:rotate-180 motion-reduce:transition-none" aria-hidden />
              </CollapsibleTrigger>
            </span>
          </div>
        </div>
        {view.sender && <SenderFlagLines sender={view.sender} />}
        <SenderWaitLine view={view} expirySoon={expirySoon} />
        {forwarded && (
          <p className="text-muted-foreground flex items-start gap-1.5 text-xs" data-testid="mail-forwarded">
            <Forward className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {/* The Verlauf's words for the same forward: its author first, never confirmed, the sender as the forwarder. */}
              {t('header.forwardedFrom', {
                who: forwarded.name && forwarded.address ? `${forwarded.name} ‹${forwarded.address}›` : (forwarded.name ?? forwarded.address ?? ''),
                forwarder: view.sender ? senderDisplayName(view.sender) : '',
              })}
            </span>
            <Toggletip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t('header.forwardedExplain')}
                  className="hover:text-foreground touch-target inline-flex size-4 shrink-0 items-center justify-center rounded-inline outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Info className="size-3.5" aria-hidden />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-72">{t('header.forwardedExplain')}</TooltipContent>
            </Toggletip>
          </p>
        )}
        {expirySoon && (
          <FactLine icon={Timer} tone="warning" testId="mail-expires-soon">
            {t('header.expiresSoon', { date: expiry })}
          </FactLine>
        )}
        <CollapsibleContent data-testid="mail-details">
          <QuietPanel className="mt-1 gap-3 text-xs">
            <dl className="text-muted-foreground grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
              {view.sender && (
                <>
                  <dt>{t('trust.technical.label')}</dt>
                  <dd className="[overflow-wrap:anywhere]" data-testid="mail-trust-technical">
                    <SenderTrustTechnical sender={view.sender} impersonation={view.impersonation} claim={mailClaimOf(view)} />
                  </dd>
                </>
              )}
              {view.sentAt && (
                <>
                  <dt>{t('header.sentLabel')}</dt>
                  <dd className="tabular-nums">{formatAbsoluteTime(view.sentAt, locale)}</dd>
                </>
              )}
              <dt>{t('header.receivedLabel')}</dt>
              <dd className="tabular-nums">{formatAbsoluteTime(view.receivedAt, locale)}</dd>
              {recipients.map((participant, index) => (
                <div key={`${participant.role}-${participant.address}-${index}`} className="contents">
                  <dt>{t(`header.${participant.role === 'reply_to' ? 'replyTo' : participant.role}`)}</dt>
                  <dd className="[overflow-wrap:anywhere]">{participant.name ? `${participant.name} ‹${participant.address}›` : participant.address}</dd>
                </div>
              ))}
              {view.status === 'waiting' && (
                <>
                  <dt>{t('header.waitsLabel')}</dt>
                  <dd className="tabular-nums" data-testid="mail-expires">
                    {t('header.waitsUntil', { date: expiry })}
                  </dd>
                </>
              )}
            </dl>
            {view.originalHeld && view.rawScan === 'clean' && (
              <div className="flex flex-col items-start gap-1">
                <BusyButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  busy={downloading}
                  busyLabel={t('header.original')}
                  icon={<Download aria-hidden />}
                  onClick={() => void download()}
                  data-testid="mail-original"
                >
                  {t('header.original')}
                </BusyButton>
                <p className="text-muted-foreground">{t('header.originalHint')}</p>
              </div>
            )}
            {view.originalHeld && view.rawScan === 'infected' && (
              <FactLine icon={ShieldAlert} tone="danger" testId="mail-original-infected">
                {t('header.originalNotClean')}
              </FactLine>
            )}
            {view.originalHeld && (view.rawScan === 'pending' || view.rawScan === 'failed') && (
              <FactLine icon={Timer}>{t('header.originalScanning')}</FactLine>
            )}
          </QuietPanel>
        </CollapsibleContent>
      </header>
    </Collapsible>
  )
}

function MetaDot({ className }: { className?: string }): JSX.Element {
  return (
    <span aria-hidden className={cn('text-muted-foreground/40', className)}>
      ·
    </span>
  )
}
