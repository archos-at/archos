'use client'

import { Arrival } from '@/components/motion/height-arrival'
import type { JSX } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LoadError } from '@/components/ui/load-error'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addPartyAddress, listProjectParties } from '@/adapters/api/project-parties-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { useLocale, useTranslations } from '@/i18n'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'
import { partyLabel, roleWords, type PartyRole } from '@/lib/project-parties/party-vocabulary'
import type {
  PartyAddressCreateInput,
  PartyAddressResultView,
  PartyRoleInput,
  ProjectPartiesView,
  SenderPartyView,
} from '@/lib/project-parties/project-parties-wire'

export interface SenderPartyClient {
  list(projectId: string): Promise<ProjectPartiesView>
  answer(projectId: string, body: PartyAddressCreateInput): Promise<PartyAddressResultView>
}

export const senderPartyClient: SenderPartyClient = {
  list: (projectId) => listProjectParties(projectId),
  answer: addPartyAddress,
}

export interface SenderPartyLineProps {
  projectId: string
  senderParty: SenderPartyView
  mayAsk: boolean
  onAnswered: () => void
  client?: SenderPartyClient
}

const roleValue = (role: PartyRole): string => ('key' in role ? `key:${role.key}` : `id:${role.id}`)
const OTHER_ROLE = 'other'

function roleInputOf(value: string, other: string, roles: readonly PartyRole[]): PartyRoleInput {
  const chosen = value === OTHER_ROLE ? undefined : roles.find((candidate) => roleValue(candidate) === value)
  if (!chosen) return { label: other.trim() }
  return 'key' in chosen ? { key: chosen.key } : { id: chosen.id }
}

export function SenderPartyLine({ projectId, senderParty, mayAsk, onAnswered, client = senderPartyClient }: SenderPartyLineProps): JSX.Element | null {
  const t = useTranslations(inboundMailCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const [book, setBook] = useState<ProjectPartiesView | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [wholeDomain, setWholeDomain] = useState(false)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [otherRole, setOtherRole] = useState('')
  const [busy, setBusy] = useState(false)

  if (senderParty.kind === 'party') {
    return (
      <span className="arrives text-muted-foreground" data-testid="mail-sender-party">
        {partyLabel(senderParty.party, locale)}
      </span>
    )
  }
  if (!mayAsk) return null
  const { address, ruleDomain } = senderParty

  const load = async (): Promise<void> => {
    try {
      setBook(await client.list(projectId))
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }

  const opened = (next: boolean): void => {
    setOpen(next)
    if (next && book === null) void load()
  }

  const answer = async (party: PartyAddressCreateInput['party']): Promise<void> => {
    setBusy(true)
    try {
      const result = await client.answer(projectId, { address, scope: wholeDomain && ruleDomain ? 'domain' : 'address', party })
      toast.success(t('party.saved', { party: partyLabel(result.party, locale) }))
      setOpen(false)
      onAnswered()
    } catch (error) {
      const reason = error instanceof ApiRequestError ? error.reason : null
      toast.error(reason === 'party-name-taken' ? t('party.nameTaken') : reason === 'address-taken' ? t('party.addressTaken') : t('party.failed'))
    } finally {
      setBusy(false)
    }
  }

  const newReady = name.trim() !== '' && role !== '' && (role !== OTHER_ROLE || otherRole.trim() !== '')

  return (
    <Popover open={open} onOpenChange={opened}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="inline" className="touch-target h-auto p-0 text-xs" data-testid="mail-sender-party-ask">
          {t('party.ask')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex max-h-(--radix-popover-content-available-height) w-80 flex-col gap-3 overflow-y-auto overscroll-contain text-sm" data-testid="mail-sender-party-dialog">
        <p className="[overflow-wrap:anywhere]">{t('party.question', { address })}</p>
        {loadFailed ? (
          <LoadError title={t('party.loadFailed')} onRetry={load} />
        ) : book === null ? (
          <p className="text-muted-foreground text-xs">{t('party.loading')}</p>
        ) : (
          book.parties.length > 0 && (
            <ul className="animate-arrive flex max-h-56 shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain p-px" data-testid="mail-sender-party-choices">
              {book.parties.map((party) => (
                <li key={party.id}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-auto w-full justify-start py-1.5 text-left whitespace-normal [overflow-wrap:anywhere] pointer-coarse:h-auto pointer-coarse:min-h-11"
                    disabled={busy}
                    onClick={() => void answer({ id: party.id })}
                    data-testid="mail-sender-party-pick"
                  >
                    {partyLabel(party, locale)}
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}
        {ruleDomain && (
          <Label className="flex items-center gap-2 text-xs font-normal">
            <Checkbox checked={wholeDomain} onCheckedChange={(checked) => setWholeDomain(checked === true)} data-testid="mail-sender-party-domain" />
            {t('party.wholeDomain', { domain: ruleDomain })}
          </Label>
        )}
        <form
          className="flex flex-col gap-2 pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (newReady) void answer({ name: name.trim(), role: roleInputOf(role, otherRole, book?.roles ?? []) })
          }}
        >
          <p className="text-muted-foreground text-xs">{t('party.new')}</p>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('party.name')} aria-label={t('party.name')} data-testid="mail-sender-party-name" />
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger aria-label={t('party.role')} data-testid="mail-sender-party-role">
              <SelectValue placeholder={t('party.role')} />
            </SelectTrigger>
            <SelectContent>
              {(book?.roles ?? []).map((candidate) => (
                <SelectItem key={roleValue(candidate)} value={roleValue(candidate)}>
                  {roleWords(candidate, locale).label}
                </SelectItem>
              ))}
              <SelectItem value={OTHER_ROLE}>{t('party.otherRole')}</SelectItem>
            </SelectContent>
          </Select>
          <Arrival>
            {role === OTHER_ROLE && (
              <Input value={otherRole} onChange={(event) => setOtherRole(event.target.value)} placeholder={t('party.otherRoleName')} aria-label={t('party.otherRoleName')} />
            )}
          </Arrival>
          <Button type="submit" size="sm" disabled={!newReady || busy} data-testid="mail-sender-party-create">
            {t('party.create')}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
