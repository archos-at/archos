'use client'

import { useState, type FormEvent, type JSX } from 'react'
import { Copy, Link2, X } from 'lucide-react'
import { PresentRows } from '@/components/motion/presence-list'
import { ReceiptGlyph, ReceiptWord } from '@/components/motion/swap'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { GUEST_ROLES, type GuestLinkView, type GuestRole, type InviteGuestResponse } from '@/lib/guest-review/wire'
import type { RoundPerson } from '../start-review-dialog'
import { useGuestLinks, type GuestLinks } from '../../../hooks/use-guest-links'

const dayOf = (iso: string) => localCalendarDay(new Date(iso))

export function GuestInvite({ links, onInvited }: { links: Pick<GuestLinks, 'invite'>; onInvited: (person: RoundPerson) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState<GuestRole>('responds')
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const [made, setMade] = useState<InviteGuestResponse | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setState('sending')
    try {
      const result = await links.invite({
        name: name.trim(),
        email: email.trim() || null,
        company: company.trim() || null,
        label: company.trim().slice(0, 40) || null,
        role,
      })
      onInvited(result.person)
      setMade(result)
      setName('')
      setEmail('')
      setCompany('')
      setState('idle')
    } catch {
      setState('failed')
    }
  }

  if (made) return <GuestLinkReveal made={made} onDone={() => setMade(null)} />
  return (
    <form className="flex flex-col gap-2 rounded-surface border p-3" onSubmit={(event) => void submit(event)} data-testid="guest-invite">
      <span className="text-muted-foreground text-xs font-medium">{t('review.guestInvite.title')}</span>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder={t('review.guestInvite.name')} aria-label={t('review.guestInvite.name')} required />
        <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={320} placeholder={t('review.guestInvite.email')} aria-label={t('review.guestInvite.email')} />
        <Input value={company} onChange={(event) => setCompany(event.target.value)} maxLength={120} placeholder={t('review.guestInvite.company')} aria-label={t('review.guestInvite.company')} />
      </div>
      <div className="flex items-center gap-2">
        <select
          value={role}
          onChange={(event) => setRole(event.target.value as GuestRole)}
          aria-label={t('review.guestInvite.role')}
          className="bg-card h-8 w-40 rounded-sm border px-2 text-sm pointer-coarse:h-11"
          data-attr="review-guest-role-select"
        >
          {GUEST_ROLES.map((value) => (
            <option key={value} value={value}>
              {t(`review.guestInvite.roles.${value}`)}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">{t('review.start.viaLink')}</span>
        <Button type="submit" size="sm" disabled={state === 'sending' || !name.trim()} className="pointer-coarse:min-h-11" data-attr="review-guest-invite-submit">
          <Link2 className="size-3.5" aria-hidden />
          {t('review.guestInvite.submit')}
        </Button>
      </div>
      <Arrival>
        {state === 'failed' && (
          <p role="alert" className="text-destructive text-sm">
            {t('review.guestInvite.failed')}
          </p>
        )}
      </Arrival>
    </form>
  )
}

/** Only the link's hash is kept, so this is the one time it can be shown. */
export function GuestLinkReveal({ made, onDone }: { made: InviteGuestResponse; onDone: () => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made.url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const day = formatShortDay(dayOf(made.link.expiresAt), locale, localCalendarDay())
  return (
    <div className="flex flex-col gap-2 rounded-surface border p-3" data-testid="guest-link-reveal">
      <span className="text-sm font-medium">{t('review.guestInvite.linkFor', { name: made.person.name })}</span>
      <div className="flex items-center gap-2">
        <Input readOnly value={made.url} onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" aria-label={t('review.guestInvite.linkFor', { name: made.person.name })} />
        <Button type="button" size="sm" variant="secondary" onClick={() => void copy()} className="pointer-coarse:min-h-11" data-attr="review-guest-link-copy">
          <ReceiptGlyph done={copied} checkClassName="size-3.5">
            <Copy className="size-3.5" aria-hidden />
          </ReceiptGlyph>
          <ReceiptWord done={copied} word={t('review.guestInvite.copy')} doneWord={t('review.guestInvite.copied')} />
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">{t('review.guestInvite.linkHint', { name: made.person.name, day })}</p>
      <Button type="button" size="sm" variant="ghost" className="self-end pointer-coarse:min-h-11" onClick={onDone} data-attr="review-guest-link-done">
        {t('review.guestInvite.done')}
      </Button>
    </div>
  )
}

export function GuestLinkList({ links }: { links: Pick<GuestLinks, 'links' | 'unread' | 'revoke' | 'reload'> }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [failed, setFailed] = useState(false)
  if (links.unread) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p role="alert" className="text-destructive text-sm">
          {t('review.guestLinks.loadFailed')}
        </p>
        <Button type="button" variant="ghost" size="sm" className="pointer-coarse:min-h-11" onClick={() => void links.reload().catch(() => {})} data-attr="review-guest-links-retry">
          {t('review.guestLinks.retry')}
        </Button>
      </div>
    )
  }
  if (links.links.length === 0) return null
  const day = (iso: string) => formatShortDay(dayOf(iso), locale, localCalendarDay())
  const stateOf = (link: GuestLinkView) =>
    link.state === 'revoked' && link.revokedAt
      ? t('review.guestLinks.revoked', { day: day(link.revokedAt) })
      : link.state === 'expired'
        ? t('review.guestLinks.expired', { day: day(link.expiresAt) })
        : t('review.guestLinks.active', { day: day(link.expiresAt) })
  const revoke = async (linkId: string) => {
    setFailed(false)
    try {
      await links.revoke(linkId)
    } catch {
      setFailed(true)
    }
  }
  return (
    <section className="flex flex-col" data-testid="guest-links">
      <span className="text-muted-foreground text-xs font-medium">{t('review.guestLinks.title', { count: links.links.length })}</span>
      <ul className="flex flex-col">
        <PresentRows>
          {links.links.map((link) => (
            <li key={link.id} className="flex min-h-10 items-center gap-2 border-b text-sm last:border-b-0" data-testid="guest-link">
              <span className="min-w-0 flex-1 truncate">
                {link.name}
                <span className="text-muted-foreground">{` · ${stateOf(link)} · ${link.lastUsedAt ? t('review.guestLinks.lastOpened', { day: day(link.lastUsedAt) }) : t('review.guestLinks.notOpened')}`}</span>
              </span>
              {link.state === 'active' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 pointer-coarse:size-11"
                  aria-label={t('review.guestLinks.revoke', { name: link.name })}
                  onClick={() => void revoke(link.id)}
                  data-attr="review-guest-link-revoke"
                >
                  <X className="size-3.5" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </PresentRows>
      </ul>
      <Arrival>
        {failed && (
          <p role="alert" className="text-destructive text-sm">
            {t('review.guestLinks.revokeFailed')}
          </p>
        )}
      </Arrival>
    </section>
  )
}

/** Mounted through the start-review dialog's `invite` seam. */
export function GuestInvitePanel({ documentId, onInvited }: { documentId: string; onInvited: (person: RoundPerson) => void }): JSX.Element {
  const links = useGuestLinks(documentId, true)
  return (
    <div className="flex flex-col gap-3">
      <GuestInvite links={links} onInvited={onInvited} />
      <GuestLinkList links={links} />
    </div>
  )
}
