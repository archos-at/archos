'use client'

import { type FC, useCallback, useEffect, useRef, useState } from 'react'
import { History, ListFilter, ScrollText } from 'lucide-react'

import {
  fetchDownloadLog,
  NO_FILTERS,
  type DownloadLogEntry,
  type DownloadLogFilters,
} from '@/adapters/api/download-log-client'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ProjectClosedChip } from '@/components/projects/project-status'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemList } from '@/components/ui/item'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLocale, useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { DOWNLOAD_LOG_KINDS, SERVER_LOG_KINDS, type DownloadLogKind } from '@/lib/download-log/kinds'
import { formatAbsoluteTime } from '@/lib/format'

export interface DownloadLogPerson {
  id: string
  name: string | null
  email: string
}

interface DownloadLogViewProps {
  people: readonly DownloadLogPerson[]
  keptForDays?: number | null
  /** The office has its own file server, whose files are logged too. */
  hasServer?: boolean
  /** What the page's address asks for. */
  initial?: Partial<DownloadLogFilters>
}

const ANY = '__any__'
const folderOf = (path: string): string => path.split('/').at(-2) ?? path

export const DownloadLogView: FC<DownloadLogViewProps> = ({ people, keptForDays = null, hasServer = false, initial }) => {
  const t = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const [asked] = useState<DownloadLogFilters>(() => ({ ...NO_FILTERS, ...initial }))
  const [draft, setDraft] = useState(asked)
  const [applied, setApplied] = useState(asked)
  const [entries, setEntries] = useState<DownloadLogEntry[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [retentionDays, setRetentionDays] = useState(keptForDays)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const requestRef = useRef(0)

  const load = useCallback(async (filters: DownloadLogFilters, cursor: string | null) => {
    const request = ++requestRef.current
    setLoading(true)
    setFailed(false)
    try {
      const page = await fetchDownloadLog(filters, cursor)
      if (request !== requestRef.current) return
      setEntries((previous) => (cursor && previous ? [...previous, ...page.entries] : page.entries))
      setNextCursor(page.nextCursor)
      setRetentionDays(page.retentionDays)
    } catch {
      if (request !== requestRef.current) return
      setFailed(true)
      if (!cursor) setEntries(null)
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(asked, null)
  }, [load, asked])

  const apply = (): void => {
    setApplied(draft)
    setEntries(null)
    void load(draft, null)
  }
  const reset = (): void => {
    setDraft(NO_FILTERS)
    setApplied(NO_FILTERS)
    setEntries(null)
    void load(NO_FILTERS, null)
  }

  const placeLabel = (entry: DownloadLogEntry): string => {
    if (entry.scope === 'office_shelf') return t('downloadLog.place.officeShelf')
    if (entry.scope === 'session') return t('downloadLog.place.session')
    const project = entry.projectName ?? t('downloadLog.place.projectGone')
    if (entry.serverPath) return `${project} · ${folderOf(entry.serverPath)}`
    if (!entry.folderId) return `${project} · ${t('downloadLog.place.root')}`
    if (entry.nameWithheld) return `${project} · ${t('downloadLog.place.folderWithheld')}`
    return `${project} · ${entry.folderPath ?? t('downloadLog.place.folderGone')}`
  }

  const kindLabel = (kind: DownloadLogKind, onServer: boolean): string => (onServer && kind === 'text' ? t('downloadLog.serverText') : t(`downloadLog.kinds.${kind}`))
  const kindsOffered: readonly DownloadLogKind[] = draft.source === 'server' ? SERVER_LOG_KINDS : DOWNLOAD_LOG_KINDS.filter((kind) => hasServer || (kind !== 'copy' && kind !== 'beginning'))

  const actionChip = (entry: DownloadLogEntry) => (
    <Chip variant={entry.access === 'download' ? 'info' : 'muted'} size="sm" className="whitespace-normal">
      {kindLabel(entry.kind, Boolean(entry.serverPath))}
    </Chip>
  )

  const personName = (entry: DownloadLogEntry) => (
    <>
      <span title={entry.person?.email || undefined}>{entry.person?.name ?? entry.person?.email ?? entry.userId}</span>
      {!entry.person && <span className="text-muted-foreground block text-xs font-normal">{t('downloadLog.unknownPerson')}</span>}
    </>
  )

  const documentName = (entry: DownloadLogEntry) => (
    <>
      {entry.documentName !== null ? (
        <span className="break-words">{entry.documentName}</span>
      ) : (
        <span className="text-muted-foreground italic" data-testid="download-log-name-withheld">
          {t('downloadLog.nameWithheld')}
        </span>
      )}
      {entry.versionId && (
        <span className="text-muted-foreground block text-xs font-normal">
          {t('downloadLog.version', { id: entry.versionId.slice(0, 8) })}
        </span>
      )}
    </>
  )

  const place = (entry: DownloadLogEntry) => (
    <>
      {placeLabel(entry)}
      {entry.projectStatus === 'closed' && <ProjectClosedChip projectName={entry.projectName} className="ml-2" />}
      {entry.ownList && (
        <Chip variant="warning" size="sm" className="ml-2">
          {t('downloadLog.place.ownList')}
        </Chip>
      )}
    </>
  )

  const occurred = (entry: DownloadLogEntry) => (
    <time dateTime={entry.occurredAt}>{formatAbsoluteTime(entry.occurredAt, locale)}</time>
  )

  const filtered = Object.values(applied).some((value) => value !== '')
  const filtersSet = Object.entries(applied).filter(([field, value]) => value !== '' && field !== 'source').length

  return (
    <div className="flex flex-col gap-4" data-testid="download-log">
      <p className="text-muted-foreground max-w-2xl text-pretty text-xs leading-5">
        {[t('downloadLog.purpose'), retentionDays !== null && t('downloadLog.retention', { days: retentionDays }), t('downloadLog.readRecorded')].filter(Boolean).join(' ')}
      </p>

      <Collapsible className="flex flex-col gap-4">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="secondary" size="sm" className="self-start" data-attr="download-log-filter" data-testid="download-log-filter">
            <ListFilter aria-hidden />
            {applied.source === 'server' ? t('downloadLog.filters.openServer') : t('downloadLog.filters.open')}
            {filtersSet > 0 && <span className="text-muted-foreground tabular-nums">{filtersSet}</span>}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
      <form
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        aria-label={t('downloadLog.filters.label')}
        onSubmit={(event) => {
          event.preventDefault()
          apply()
        }}
      >
        <Field>
          <FieldLabel>{t('downloadLog.filters.person')}</FieldLabel>
          <Select
            value={draft.userId || ANY}
            onValueChange={(value) => setDraft({ ...draft, userId: value === ANY ? '' : value })}
          >
            <SelectTrigger className="w-full" aria-label={t('downloadLog.filters.person')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{t('downloadLog.filters.allPeople')}</SelectItem>
              {people.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.name ? `${person.name} (${person.email})` : person.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="download-log-document">{t('downloadLog.filters.document')}</FieldLabel>
          <Input
            id="download-log-document"
            value={draft.document}
            maxLength={200}
            placeholder={t('downloadLog.filters.documentPlaceholder')}
            onChange={(event) => setDraft({ ...draft, document: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>{t('downloadLog.filters.kind')}</FieldLabel>
          <Select
            value={draft.kind || ANY}
            onValueChange={(value) => setDraft({ ...draft, kind: value === ANY ? '' : value })}
          >
            <SelectTrigger className="w-full" aria-label={t('downloadLog.filters.kind')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{t('downloadLog.filters.allKinds')}</SelectItem>
              {kindsOffered.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kindLabel(kind, draft.source === 'server')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {hasServer && (
          <Field>
            <FieldLabel>{t('downloadLog.filters.source')}</FieldLabel>
            <Select value={draft.source || ANY} onValueChange={(value) => setDraft({ ...draft, source: value === ANY ? '' : value, kind: '' })}>
              <SelectTrigger className="w-full" aria-label={t('downloadLog.filters.source')} data-testid="download-log-source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t('downloadLog.filters.allSources')}</SelectItem>
                <SelectItem value="server">{t('downloadLog.filters.fromServer')}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="download-log-from">{t('downloadLog.filters.from')}</FieldLabel>
          <Input
            id="download-log-from"
            type="date"
            value={draft.from}
            max={draft.to || undefined}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="download-log-to">{t('downloadLog.filters.to')}</FieldLabel>
          <Input
            id="download-log-to"
            type="date"
            value={draft.to}
            min={draft.from || undefined}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit" size="field" disabled={loading}>
            {t('downloadLog.filters.apply')}
          </Button>
          <Button type="button" size="field" variant="ghost" onClick={reset} disabled={loading || (!filtered && JSON.stringify(draft) === JSON.stringify(NO_FILTERS))}>
            {t('downloadLog.filters.reset')}
          </Button>
        </div>
      </form>
        </CollapsibleContent>
      </Collapsible>

      {failed && entries === null ? (
        <EmptyState
          title={t('downloadLog.loadError')}
          action={
            <Button variant="secondary" size="sm" onClick={() => void load(applied, null)}>
              {t('downloadLog.retry')}
            </Button>
          }
        />
      ) : entries === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label={t('downloadLog.loading')}>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={t('downloadLog.empty')}
          description={t(applied.source === 'server' ? 'downloadLog.emptyHintServer' : 'downloadLog.emptyHint')}
          data-testid="download-log-empty"
          className="animate-arrive"
        />
      ) : (
        <>
          <ItemList as="ul" className="animate-arrive sm:hidden" data-testid="download-log-cards">
            {entries.map((entry) => (
              <Item as="li" key={entry.id} className="flex-col items-stretch gap-1.5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 font-medium break-words">{documentName(entry)}</div>
                  {actionChip(entry)}
                </div>
                <div className="min-w-0 text-sm break-words">{personName(entry)}</div>
                <div className="text-muted-foreground min-w-0 text-xs break-words">
                  {occurred(entry)} · {place(entry)}
                </div>
              </Item>
            ))}
          </ItemList>

          <Table className="animate-arrive table-fixed [overflow-wrap:anywhere] max-sm:hidden">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[17%]">{t('downloadLog.columns.when')}</TableHead>
                <TableHead className="w-[20%]">{t('downloadLog.columns.person')}</TableHead>
                <TableHead className="w-[22%]">{t('downloadLog.columns.action')}</TableHead>
                <TableHead>{t('downloadLog.columns.document')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.id} className="align-top">
                  <TableCell>{occurred(entry)}</TableCell>
                  <TableCell className="font-medium">{personName(entry)}</TableCell>
                  <TableCell>{actionChip(entry)}</TableCell>
                  <TableCell>
                    <div>{documentName(entry)}</div>
                    <div className="text-muted-foreground text-xs">{place(entry)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Arrival>
            {failed && <p role="alert" className="text-error text-sm">{t('downloadLog.loadError')}</p>}
          </Arrival>
          {nextCursor && (
            <div>
              <Button variant="secondary" onClick={() => void load(applied, nextCursor)} disabled={loading}>
                <History aria-hidden />
                {loading ? t('downloadLog.loading') : t('downloadLog.loadMore')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
