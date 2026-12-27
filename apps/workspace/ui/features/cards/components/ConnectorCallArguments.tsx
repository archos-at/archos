'use client'

import { useRef, type JSX } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { humanizeKey } from '@/lib/text/humanize-key'
import { cn } from '@/lib/utils'
import type { ConnectorArgument } from '../lib/connector-call'
import { holdsHidden } from '../lib/hidden-characters'
import { SpelledOutText } from './SpelledOutText'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)

const FIELDS = 'grid gap-x-3 gap-y-0.5 sm:grid-cols-[fit-content(10rem)_minmax(0,1fr)] sm:gap-y-1'
const NESTED = 'border-border border-l pl-3'

/** The service's own field name: one in our words could promise what the field does not mean there. */
function ArgumentName({ name }: { name: string }): JSX.Element {
  const asSent = holdsHidden(name)
  return (
    <dt className="text-muted-foreground min-w-0 break-words font-medium max-sm:not-first:mt-1" title={asSent ? undefined : name}>
      <SpelledOutText>{asSent ? name : humanizeKey(name)}</SpelledOutText>
    </dt>
  )
}

const PlainText = ({ children }: { children: string }): JSX.Element => (
  <span className="whitespace-pre-wrap">
    <SpelledOutText>{children}</SpelledOutText>
  </span>
)

function ArgumentValue({ value }: { value: unknown }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  if (isEmpty(value)) return <span className="text-muted-foreground italic">{t('call.empty')}</span>
  if (typeof value === 'boolean') return <>{t(value ? 'call.yes' : 'call.no')}</>
  if (Array.isArray(value)) {
    return (
      <ul className={cn('flex flex-col', value.some(isRecord) ? 'gap-2' : 'gap-0.5')}>
        {value.map((item, index) => (
          <li key={index} className={cn(Array.isArray(item) && NESTED)}>
            <ArgumentValue value={item} />
          </li>
        ))}
      </ul>
    )
  }
  if (isRecord(value)) {
    return (
      <dl className={cn(FIELDS, NESTED)}>
        {Object.entries(value).map(([key, inner]) => (
          <div key={key} className="contents">
            <ArgumentName name={key} />
            <dd className="min-w-0 break-words">
              <ArgumentValue value={inner} />
            </dd>
          </div>
        ))}
      </dl>
    )
  }
  return <PlainText>{String(value)}</PlainText>
}

export function ConnectorCallArguments({
  entries,
  unfolded,
  onToggle,
}: {
  entries: readonly ConnectorArgument[]
  unfolded: ReadonlySet<string>
  onToggle: (key: string) => void
}): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const fieldsRef = useRef<HTMLDListElement>(null)
  useHeightGlide(fieldsRef, JSON.stringify([...unfolded]))
  if (entries.length === 0) return <p className="text-muted-foreground text-sm">{t('call.noArguments')}</p>
  return (
    <>
      <dl ref={fieldsRef} className={cn(FIELDS, 'text-foreground text-sm')} aria-label={t('call.argumentsLabel')} data-testid="connector-call-arguments">
        {entries.map(({ key, value, length, preview }) => {
          const open = preview === null || unfolded.has(key)
          return (
            <div key={key} className="contents">
              <ArgumentName name={key} />
              <dd className="min-w-0 break-words" data-testid="connector-call-value">
                {open ? <ArgumentValue value={value} /> : <PlainText>{preview}</PlainText>}
                {preview !== null && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="mt-0.5 block h-auto p-0 text-xs"
                    aria-expanded={open}
                    data-attr="connector-call-value-expand"
                    onClick={() => onToggle(key)}
                  >
                    {open ? t('call.showLess') : t('call.showAll', { length })}
                  </Button>
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      {entries.some(({ hidden }) => hidden) && (
        <FactLine icon={AlertTriangle} tone="warning" className="card-caption" testId="connector-call-hidden">
          {t('call.hidden')}
        </FactLine>
      )}
    </>
  )
}
