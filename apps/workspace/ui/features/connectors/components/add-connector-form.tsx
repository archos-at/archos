'use client'

import { useEffect, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, Info } from 'lucide-react'
import { addConnector, removeConnector, signInToConnector } from '@/adapters/api/connectors-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { MAX_CONNECTOR_NAME, MAX_CONNECTOR_URL, type ConnectorAdd, type ConnectorView, type DirectoryEntry } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { AGAIN_BECAUSE, type AddAgain } from '../hooks/use-adding'
import { fullAddress } from '../lib/full-address'
import { leaveForSignIn } from '../lib/leave-for-sign-in'

const SIGN_IN_WAYS = ['automatic', 'key', 'app'] as const
type SignInWay = (typeof SIGN_IN_WAYS)[number]

const WAY_LABELS: Record<SignInWay, string> = { automatic: 'form.automatic', key: 'form.withKey', app: 'form.withApp' }

type AddressProblem = 'urlInvalid' | 'urlRefused' | 'unreachable' | 'issuerMismatch' | 'exists'
type AddProblem = AddressProblem | AddAgain['because'] | 'keyRefused' | 'limit' | 'failed'

const ADDRESS_PROBLEMS: readonly (AddProblem | null)[] = ['urlInvalid', 'urlRefused', 'unreachable', 'issuerMismatch', 'exists']

const WAY_BECAUSE: Partial<Record<AddProblem, 'app' | 'key'>> = { needsApp: 'app', appRefused: 'app', needsKey: 'key' }
const FIELD_OF_WAY = { app: '#connector-form-client-id', key: '#connector-form-key' } as const

const PROBLEM_OF_REASON: Readonly<Record<string, AddProblem>> = {
  'connector-address': 'urlRefused',
  'connector-unreachable': 'unreachable',
  'connector-issuer-mismatch': 'issuerMismatch',
  'connector-exists': 'exists',
  'connector-limit': 'limit',
  'connector-signed-out': 'keyRefused',
}

const addProblemOf = (error: unknown): AddProblem =>
  (error instanceof ApiRequestError && error.reason && PROBLEM_OF_REASON[error.reason]) || 'failed'

/** While it waits, the person can still give up. Once they are leaving for the sign-in page, it is too late. */
export type AddingStage = 'filling' | 'waiting' | 'leaving'

export interface AddConnectorFormProps {
  forOffice: boolean
  connectors: readonly ConnectorView[]
  again: AddAgain | null
  /** Picked in the directory: its address is fixed, and how it signs people in is known. */
  entry: DirectoryEntry | null
  /** What the address field starts with. */
  address: string
  onBack: (() => void) | null
  onAdded: (connector: ConnectorView) => void
  onListChanged: () => void
  stage: AddingStage
  onStage: (stage: AddingStage) => void
}

export function AddConnectorForm({
  forOffice,
  connectors,
  again,
  entry,
  address: startAddress,
  onBack,
  onAdded,
  onListChanged,
  stage,
  onStage,
}: AddConnectorFormProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const [name, setName] = useState(again?.connector.name ?? entry?.title.slice(0, MAX_CONNECTOR_NAME) ?? '')
  const [url, setUrl] = useState(again?.connector.url ?? entry?.url ?? startAddress)
  const [way, setWay] = useState<SignInWay>((again && WAY_BECAUSE[again.because]) ?? entry?.signIn ?? 'automatic')
  const [key, setKey] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [advanced, setAdvanced] = useState(again !== null)
  const [confirmed, setConfirmed] = useState(false)
  const [problem, setProblem] = useState<AddProblem | null>(again?.because ?? null)
  const [toReplace, setToReplace] = useState<string | null>(null)
  const busy = stage !== 'filling'
  const form = useRef<HTMLFormElement>(null)
  const waited = useRef(false)
  const open = useRef(new AbortController())
  useEffect(() => {
    const until = new AbortController()
    open.current = until
    return () => until.abort()
  }, [])

  useEffect(() => {
    const cameBack = waited.current && stage === 'filling'
    waited.current = stage !== 'filling'
    const wayNow = problem && WAY_BECAUSE[problem]
    if (cameBack && wayNow && !isCoarsePointer()) form.current?.querySelector<HTMLElement>(FIELD_OF_WAY[wayNow])?.focus()
  }, [stage, problem])

  const keyGiven = way !== 'key' || forOffice || key.trim() !== ''
  const appGiven = way !== 'app' || clientId.trim() !== ''
  const ready = confirmed && name.trim() !== '' && url.trim() !== '' && keyGiven && appGiven

  const inputWith = (address: string): ConnectorAdd => ({
    name: name.trim(),
    url: address,
    ...(forOffice ? { forOffice } : {}),
    ...(way === 'key' ? { signIn: 'key' as const } : {}),
    ...(way === 'app' ? { clientId: clientId.trim(), ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}) } : {}),
    responsibilityConfirmed: true,
  })

  const takeBack = async (id: string, because: AddProblem): Promise<void> => {
    setProblem(because)
    const wayNow = WAY_BECAUSE[because]
    if (wayNow) setWay(wayNow)
    if (wayNow || (because === 'keyRefused' && !wantsKey)) setAdvanced(true)
    const wasThereBefore = connectors.some((connector) => connector.id === id)
    if (wasThereBefore) return onListChanged()
    try {
      await removeConnector(id)
    } catch {
      setToReplace(id)
      onListChanged()
    }
  }

  const add = async (address: string): Promise<void> => {
    if (toReplace) {
      await removeConnector(toReplace)
      setToReplace(null)
      onListChanged()
    }
    const { signal } = open.current
    const connector = await addConnector(inputWith(address))
    try {
      signal.throwIfAborted()
      if (forOffice && way === 'key') return onAdded(connector)
      const answer = await signInToConnector(connector.id, way === 'key' ? key.trim() : undefined, signal)
      if (answer.needs === 'registered-app' || answer.needs === 'key') return await takeBack(connector.id, AGAIN_BECAUSE[answer.needs])
      if (answer.signInUrl && !forOffice) {
        onStage('leaving')
        await leaveForSignIn(answer.signInUrl)
      }
      onAdded(answer.connector)
    } catch (error) {
      await takeBack(connector.id, addProblemOf(error))
    }
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const address = fullAddress(url)
    if (!address) return setProblem('urlInvalid')
    setUrl(address)
    setProblem(null)
    onStage('waiting')
    try {
      await add(address)
    } catch (error) {
      setProblem(addProblemOf(error))
      if (error instanceof ApiRequestError && error.status === 403) onListChanged()
    } finally {
      onStage('filling')
    }
  }

  const addressProblem = ADDRESS_PROBLEMS.includes(problem)
  const addressError = addressProblem && <FieldError id="connector-form-url-error">{t(`form.${problem}`)}</FieldError>
  const wantsKey = !forOffice && entry?.signIn === 'key'
  const keyField = (
    <Field>
      <FieldLabel htmlFor="connector-form-key">{t('form.key')}</FieldLabel>
      <Input
        id="connector-form-key"
        type="password"
        autoComplete="off"
        value={key}
        onChange={(event) => setKey(event.target.value)}
        aria-invalid={problem === 'keyRefused' || undefined}
      />
      <Arrival>
        {problem === 'keyRefused' && <FieldError>{t('form.keyRefused')}</FieldError>}
      </Arrival>
    </Field>
  )

  return (
    <form ref={form} onSubmit={(event) => void submit(event)} noValidate className="arrives flex min-w-0 flex-col gap-5">
      <DialogHeader>
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground -mt-1.5 mb-1 -ml-2.5 self-start"
            disabled={busy}
            onClick={onBack}
            data-testid="connector-form-back"
          >
            <ArrowLeft aria-hidden />
            {t('form.backToStore')}
          </Button>
        )}
        <DialogTitle>{t(forOffice ? 'form.titleOffice' : 'form.title')}</DialogTitle>
        <DialogDescription>
          {t(descriptionOf(forOffice, way))}
        </DialogDescription>
      </DialogHeader>

      <FieldGroup>
        {entry && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 rounded-control border p-3" data-testid="connector-form-entry">
              <ConnectorIcon name={entry.title} src={entry.icon} size={40} />
              <div className="min-w-0 text-sm">
                <p className="font-medium [overflow-wrap:anywhere]">{entry.domain}</p>
                <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
                  <span className="sr-only">{t('form.url')}: </span>
                  {entry.url}
                </p>
              </div>
            </div>
            {addressError}
          </div>
        )}
        <Field>
          <FieldLabel htmlFor="connector-form-name">{t('form.name')}</FieldLabel>
          <Input
            id="connector-form-name"
            value={name}
            maxLength={MAX_CONNECTOR_NAME}
            autoComplete="off"
            placeholder={t('form.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        {!entry && (
          <Field>
            <FieldLabel htmlFor="connector-form-url">{t('form.url')}</FieldLabel>
            <Input
              id="connector-form-url"
              type="url"
              value={url}
              maxLength={MAX_CONNECTOR_URL}
              autoComplete="off"
              placeholder="https://mcp.example.com/mcp"
              onChange={(event) => setUrl(event.target.value)}
              aria-invalid={addressProblem || undefined}
              aria-describedby={addressProblem ? 'connector-form-url-error' : undefined}
            />
            {addressError}
          </Field>
        )}
        {wantsKey && way === 'key' && keyField}

        <Collapsible open={advanced} onOpenChange={setAdvanced}>
          <CollapsibleTrigger
            className={cn(
              'group/advanced text-muted-foreground hover:text-foreground touch-target -ml-0.5 inline-flex items-center gap-1 rounded-control text-sm',
              FOCUS_RING,
            )}
            data-testid="connector-form-advanced"
          >
            <ChevronRight
              className="duration-quick size-4 transition-transform ease-out group-data-[state=open]/advanced:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            {t('form.advanced')}
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-4 pt-3">
            <Arrival>
              {problem && WAY_BECAUSE[problem] && (
                <Alert variant="warning" data-testid="connector-form-note">
                  <Info aria-hidden />
                  <AlertDescription className="text-foreground">{t(`form.${problem}`)}</AlertDescription>
                </Alert>
              )}
            </Arrival>
            <Field>
              <FieldLabel id="connector-form-way">{t('form.signIn')}</FieldLabel>
              <RadioGroup
                aria-labelledby="connector-form-way"
                value={way}
                onValueChange={(next) => setWay(SIGN_IN_WAYS.find((candidate) => candidate === next) ?? 'automatic')}
                className="gap-3 pt-1"
              >
                {SIGN_IN_WAYS.map((candidate) => (
                  <WayOption key={candidate} way={candidate} label={t(WAY_LABELS[candidate])} hint={wayHint(candidate, forOffice, t)}>
                    {way === candidate && candidate === 'key' && !wantsKey && !forOffice && keyField}
                    {way === candidate && candidate === 'app' && (
                      <>
                        <Field>
                          <FieldLabel htmlFor="connector-form-client-id">{t('form.clientId')}</FieldLabel>
                          <Input
                            id="connector-form-client-id"
                            autoComplete="off"
                            value={clientId}
                            onChange={(event) => setClientId(event.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="connector-form-client-secret">{t('form.clientSecret')}</FieldLabel>
                          <Input
                            id="connector-form-client-secret"
                            type="password"
                            autoComplete="off"
                            value={clientSecret}
                            onChange={(event) => setClientSecret(event.target.value)}
                          />
                        </Field>
                      </>
                    )}
                  </WayOption>
                ))}
              </RadioGroup>
            </Field>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex items-start gap-2.5">
          <Checkbox
            id="connector-form-responsible"
            className="mt-0.5"
            checked={confirmed}
            onCheckedChange={(next) => setConfirmed(next === true)}
            data-testid="connector-form-responsible"
          />
          <Label htmlFor="connector-form-responsible" className="text-pretty font-normal leading-5">
            {t(forOffice ? 'form.responsibleOffice' : 'form.responsibleMine')}
          </Label>
        </div>
        <Arrival>
          {(problem === 'failed' || problem === 'limit') && <FieldError>{t(`form.${problem}`)}</FieldError>}
        </Arrival>
      </FieldGroup>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="ghost" disabled={stage === 'leaving'} data-testid="connector-form-cancel">
            {t('form.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" loading={busy} disabled={!ready} data-testid="connector-form-submit" data-attr="connector-form-submit">
          {t('form.submit')}
        </Button>
      </DialogFooter>
    </form>
  )
}

function descriptionOf(forOffice: boolean, way: SignInWay): string {
  if (way === 'key') return forOffice ? 'form.officeKey' : 'form.mineKey'
  return forOffice ? 'form.office' : 'form.mine'
}

function wayHint(way: SignInWay, forOffice: boolean, t: (key: string) => string): string | null {
  if (way === 'key') return forOffice ? t('form.withKeyOfficeHint') : null
  return t(way === 'app' ? 'form.withAppHint' : 'form.automaticHint')
}

function WayOption({ way, label, hint, children }: { way: SignInWay; label: string; hint: string | null; children: ReactNode }): JSX.Element {
  const id = `connector-form-way-${way}`
  return (
    <div className="flex items-start gap-2.5">
      <RadioGroupItem id={id} value={way} className="touch-target mt-0.5" aria-describedby={hint ? `${id}-hint` : undefined} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor={id} className="font-normal leading-5">
            {label}
          </Label>
          {hint && (
            <p id={`${id}-hint`} className="text-muted-foreground text-xs">
              {hint}
            </p>
          )}
        </div>
        <Arrival className="gap-3">{children}</Arrival>
      </div>
    </div>
  )
}
