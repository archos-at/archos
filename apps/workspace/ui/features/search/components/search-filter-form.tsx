'use client'

import type { JSX, KeyboardEvent } from 'react'
import { useId, useState } from 'react'

import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SuggestInput, type SuggestOption } from '@/components/ui/suggest-input'
import { Switch } from '@/components/ui/switch'
import { useLocale, useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { DOSSIER_FACT_KEYS, type DossierFactKey } from '@/lib/documents/dossier'
import { DOCUMENT_REFERENCE_KINDS } from '@/lib/documents/dossier'
import type { DocumentFilters, FacetCount, SuggestDimension } from '@/lib/search/search-wire'
import { formatDecimalInput, parseDecimalInput, type DecimalInput } from '@/lib/text/parse-decimal'
import { useFilterSuggestions, type SuggestQuestion } from '../hooks/use-filter-suggestions'
import { useSearchLabels } from '../hooks/use-search-labels'
import { splitList } from '../lib/active-filters'
import { captureSuggestionPicked } from '../lib/search-telemetry'
import { compactFilters, NUMERIC_FACT_KEYS, type SearchUrlState } from '../lib/search-url'
import { FieldPair, FieldStack, KeyFieldRow, RailBody, RailSection } from './search-atoms'

export interface SearchFilterFormProps {
  state: SearchUrlState
  onChange: (next: SearchUrlState) => void
  currentUserId?: string
  defaultOpen?: boolean
}

type NumberProblem = Extract<DecimalInput, { status: 'invalid' }>['reason']

function readBound(text: string, locale: string): { value?: number; problem: NumberProblem | null } {
  const parsed = parseDecimalInput(text, locale)
  if (parsed.status === 'invalid') return { problem: parsed.reason }
  return { ...(parsed.status === 'valid' ? { value: parsed.value } : {}), problem: null }
}

export function SearchKeyFilters({ state, onChange }: Pick<SearchFilterFormProps, 'state' | 'onChange'>): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const f = state.filters
  const set = (patch: Partial<DocumentFilters>): void => onChange({ ...state, filters: compactFilters({ ...f, ...patch }) })
  return (
    <RailSection title={t('keyTitle')} fixed testId="search-key-filters">
      <RailBody>
        {/* Two short codes, one row: the Index is a letter or two. Their example is the placeholder, not a hint line under each. */}
        <KeyFieldRow>
          <CommitText
            label={t('planNumber')}
            placeholder={t('planNumberPlaceholder')}
            value={f.planNumber ?? ''}
            onCommit={(value) => set({ planNumber: value || undefined })}
            suggest={{ dimension: 'planNumber' }}
            testId="filter-plan-number"
          />
          <CommitText
            label={t('planIndex')}
            placeholder={t('planIndexPlaceholder')}
            title={t('listHint')}
            value={(f.planIndex ?? []).join(', ')}
            onCommit={(value) => set({ planIndex: splitList(value) })}
            suggest={{ dimension: 'planIndex' }}
            list
            testId="filter-plan-index"
          />
        </KeyFieldRow>
        {/* The register says it above its table (`SearchRegisterBar`): one control per view for one setting. */}
        <Arrival>
          {state.view === 'register' ? null : (
            <Flag label={t('currentOnly')} checked={Boolean(f.currentOnly)} onChange={(on) => set({ currentOnly: on || undefined })} testId="filter-current" />
          )}
        </Arrival>
      </RailBody>
    </RailSection>
  )
}

export function SearchFilterForm({ state, onChange, currentUserId, defaultOpen = false }: SearchFilterFormProps): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const f = state.filters
  const set = (patch: Partial<DocumentFilters>): void => onChange({ ...state, filters: compactFilters({ ...f, ...patch }) })

  return (
    <RailSection title={t('title')} defaultOpen={defaultOpen} testId="search-more-filters">
      <RailBody>
        <DateRange label={t('planDate')} value={f.planDate} onChange={(range) => set({ planDate: range })} testId="filter-plan-date" />
        {/* An example in the field, as the dates and the Plannummer have; what else it takes is the tooltip. */}
        <CommitText
          label={t('scale')}
          placeholder={t('scalePlaceholder')}
          title={t('listHint')}
          value={(f.scale ?? []).join(', ')}
          onCommit={(value) => set({ scale: splitList(value) })}
          suggest={{ dimension: 'scale' }}
          list
          testId="filter-scale"
        />
        <CommitText
          label={t('place')}
          placeholder={t('placePlaceholder')}
          title={t('placeHint')}
          value={f.place ?? ''}
          onCommit={(value) => set({ place: value || undefined })}
          suggest={{ dimension: 'place' }}
          testId="filter-place"
        />
        <FactAdder onAdd={(fact) => set({ facts: [...(f.facts ?? []), fact] })} />
        <DateRange label={t('uploaded')} value={f.uploaded} onChange={(range) => set({ uploaded: range })} testId="filter-uploaded" />
        {/* Beside the upload date: "what changed recently" is the two together. */}
        <Flag label={t('factsChanged')} checked={Boolean(f.factsChanged)} onChange={(on) => set({ factsChanged: on || undefined })} testId="filter-facts-changed" />
        {currentUserId ? (
          <Flag
            label={t('uploadedByMe')}
            checked={(f.uploadedBy ?? []).includes(currentUserId)}
            onChange={(on) =>
              set({ uploadedBy: on ? [...new Set([...(f.uploadedBy ?? []), currentUserId])] : (f.uploadedBy ?? []).filter((id) => id !== currentUserId) })
            }
            testId="filter-uploaded-by-me"
          />
        ) : null}
        <NumberRange
          label={t('pages')}
          min={f.pages?.min}
          max={f.pages?.max}
          onChange={(min, max) =>
            set({
              pages:
                min === undefined && max === undefined
                  ? undefined
                  : { ...(min !== undefined ? { min: Math.max(0, Math.trunc(min)) } : {}), ...(max !== undefined ? { max: Math.max(0, Math.trunc(max)) } : {}) },
            })
          }
        />
        <Flag label={t('incompleteRead')} checked={Boolean(f.incompleteRead)} onChange={(on) => set({ incompleteRead: on || undefined })} testId="filter-incomplete" />
        <Flag label={t('includeArchived')} checked={Boolean(f.includeArchived)} onChange={(on) => set({ includeArchived: on || undefined })} testId="filter-archived" />
      </RailBody>
    </RailSection>
  )
}

interface CommitTextProps {
  label: string
  placeholder?: string
  title?: string
  value: string
  onCommit: (value: string) => void
  clearOnCommit?: boolean
  suggest: Omit<SuggestQuestion, 'prefix'>
  list?: boolean
  testId?: string
}

function CommitText(props: CommitTextProps): JSX.Element {
  return <CommitTextField key={props.value} {...props} />
}

function useSuggestOptions(dimension: SuggestDimension): (values: readonly FacetCount[]) => SuggestOption[] {
  const t = useTranslations(searchCopy, 'filters')
  return (values) =>
    values.map((facet) => {
      const kind = dimension === 'cites' ? facet.value.slice(0, facet.value.indexOf(':')) : ''
      return {
        value: facet.value,
        label: facet.label ?? facet.value,
        count: facet.count,
        hint: (DOCUMENT_REFERENCE_KINDS as readonly string[]).includes(kind) ? t(`referenceKinds.${kind}`) : undefined,
      }
    })
}

function CommitTextField({
  label,
  placeholder,
  title,
  value,
  onCommit,
  clearOnCommit = false,
  suggest,
  list = false,
  testId,
}: CommitTextProps): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const id = useId()
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const typing = list ? (draft.split(',').at(-1) ?? '') : draft
  const values = useFilterSuggestions(suggest, typing, focused)
  const toOptions = useSuggestOptions(suggest.dimension)
  const taken = new Set(list ? splitList(draft).map((entry) => entry.toLocaleLowerCase()) : [])
  const options = toOptions(values.filter((facet) => !taken.has(facet.value.toLocaleLowerCase())))
  const commit = (text: string = draft): void => {
    const next = text.trim()
    if (next === value) return
    onCommit(next)
    if (clearOnCommit) setDraft('')
  }
  const pick = (option: SuggestOption, index: number): void => {
    captureSuggestionPicked(suggest.dimension, index + 1, typing)
    const text = list ? [...splitList(draft.slice(0, Math.max(0, draft.lastIndexOf(',')))), option.value].join(', ') : option.value
    setDraft(text)
    commit(text)
  }
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <SuggestInput
        id={id}
        value={draft}
        onValueChange={setDraft}
        options={options}
        onPick={pick}
        onCommit={() => commit()}
        onFocusChange={setFocused}
        listLabel={t('suggestions')}
        placeholder={placeholder}
        title={title}
        data-testid={testId}
      />
    </Field>
  )
}

function DateRange({
  label,
  value,
  onChange,
  testId,
}: {
  label: string
  value: { from?: string; to?: string } | undefined
  onChange: (range: { from?: string; to?: string } | undefined) => void
  testId?: string
}): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const id = useId()
  const change = (patch: { from?: string; to?: string }): void => {
    const next = { ...value, ...patch }
    const from = next.from || undefined
    const to = next.to || undefined
    onChange(from === undefined && to === undefined ? undefined : { ...(from ? { from } : {}), ...(to ? { to } : {}) })
  }
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-from`}>{label}</FieldLabel>
      <FieldStack>
        <DateInput
          id={`${id}-from`}
          placeholderPrefix={t('from')}
          aria-label={`${label} ${t('from')}`}
          value={value?.from ?? ''}
          max={value?.to}
          onChange={(from) => change({ from })}
          data-testid={testId ? `${testId}-from` : undefined}
        />
        <DateInput
          placeholderPrefix={t('to')}
          aria-label={`${label} ${t('to')}`}
          value={value?.to ?? ''}
          min={value?.from}
          onChange={(to) => change({ to })}
          data-testid={testId ? `${testId}-to` : undefined}
        />
      </FieldStack>
    </Field>
  )
}

function NumberRange({
  label,
  min,
  max,
  onChange,
}: {
  label: string
  min: number | undefined
  max: number | undefined
  onChange: (min: number | undefined, max: number | undefined) => void
}): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const id = useId()
  const { locale } = useLocale()
  const [draftMin, setDraftMin] = useState(formatDecimalInput(min ?? null, locale))
  const [draftMax, setDraftMax] = useState(formatDecimalInput(max ?? null, locale))
  const [shown, setShown] = useState({ min, max })
  if (shown.min !== min || shown.max !== max) {
    setShown({ min, max })
    if (shown.min !== min) setDraftMin(formatDecimalInput(min ?? null, locale))
    if (shown.max !== max) setDraftMax(formatDecimalInput(max ?? null, locale))
  }
  const [left, setLeft] = useState(false)
  const lower = readBound(draftMin, locale)
  const upper = readBound(draftMax, locale)
  const problem = lower.problem ?? upper.problem
  const invalid = lower.value !== undefined && upper.value !== undefined && lower.value > upper.value
  const commit = (): void => {
    setLeft(true)
    if (invalid || problem) return
    if (lower.value !== min || upper.value !== max) onChange(lower.value, upper.value)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') commit()
  }
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-min`}>{label}</FieldLabel>
      <FieldPair>
        <Input id={`${id}-min`} inputMode="decimal" placeholder={t('min')} aria-label={`${label} ${t('min')}`} aria-invalid={(left && lower.problem !== null) || undefined} value={draftMin} onChange={(event) => setDraftMin(event.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
        <Input inputMode="decimal" placeholder={t('max')} aria-label={`${label} ${t('max')}`} aria-invalid={invalid || (left && upper.problem !== null) || undefined} value={draftMax} onChange={(event) => setDraftMax(event.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
      </FieldPair>
      <Arrival>
        {invalid ? <FieldError>{t('rangeInvalid')}</FieldError> : left && problem ? <FieldError>{t(`numberProblems.${problem}`)}</FieldError> : null}
      </Arrival>
    </Field>
  )
}

function Flag({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (on: boolean) => void; testId?: string }): JSX.Element {
  const id = useId()
  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Switch id={id} checked={checked} onCheckedChange={onChange} data-testid={testId} />
    </Field>
  )
}

export function PartyNameFilter({ state, onChange }: Pick<SearchFilterFormProps, 'state' | 'onChange'>): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const f = state.filters
  return (
    <RailBody>
      <CommitText
        label={t('partyNameLabel')}
        placeholder={t('partyNamePlaceholder')}
        value=""
        clearOnCommit
        onCommit={(value) => {
          if (value) onChange({ ...state, filters: compactFilters({ ...f, parties: [...(f.parties ?? []), { name: value.slice(0, 120) }] }) })
        }}
        suggest={{ dimension: 'party' }}
        testId="filter-party-name"
      />
    </RailBody>
  )
}

export function CitesFilter({ state, onChange }: Pick<SearchFilterFormProps, 'state' | 'onChange'>): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const f = state.filters
  return (
    <RailBody>
      <CommitText
        label={t('citesFind')}
        placeholder={t('citesPlaceholder')}
        value=""
        clearOnCommit
        onCommit={(value) => {
          if (value && !(f.cites ?? []).includes(value)) onChange({ ...state, filters: compactFilters({ ...f, cites: [...(f.cites ?? []), value.slice(0, 120)] }) })
        }}
        suggest={{ dimension: 'cites' }}
        testId="search-facet-cites-more"
      />
    </RailBody>
  )
}

function FactAdder({ onAdd }: { onAdd: (fact: { key: DossierFactKey; equals?: string; min?: number; max?: number }) => void }): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const labels = useSearchLabels()
  const id = useId()
  const [key, setKey] = useState<DossierFactKey>('building_class')
  const [equals, setEquals] = useState('')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [focused, setFocused] = useState(false)
  const numeric = NUMERIC_FACT_KEYS.has(key)
  const { locale } = useLocale()
  const lower = readBound(min, locale)
  const upper = readBound(max, locale)
  const problem = numeric ? (lower.problem ?? upper.problem) : null
  const inverted = lower.value !== undefined && upper.value !== undefined && lower.value > upper.value
  const ready = numeric ? !problem && !inverted && (lower.value !== undefined || upper.value !== undefined) : equals.trim() !== ''
  const [tried, setTried] = useState(false)
  const missing = tried && !ready && !inverted && !problem
  const factValues = useFilterSuggestions(numeric ? null : { dimension: 'fact', factKey: key }, equals, focused)
  const toOptions = useSuggestOptions('fact')
  const add = (picked?: string): void => {
    if (!ready && picked === undefined) {
      setTried(true)
      return
    }
    setTried(false)
    const value = (picked ?? equals).trim()
    onAdd(numeric ? { key, ...(lower.value !== undefined ? { min: lower.value } : {}), ...(upper.value !== undefined ? { max: upper.value } : {}) } : { key, equals: value.slice(0, 120) })
    setEquals('')
    setMin('')
    setMax('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') add()
  }
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-key`}>{t('fact')}</FieldLabel>
      <Select value={key} onValueChange={(value) => setKey(value as DossierFactKey)}>
        <SelectTrigger id={`${id}-key`} aria-label={t('factKey')} data-testid="filter-fact-key">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DOSSIER_FACT_KEYS.map((value) => (
            <SelectItem key={value} value={value}>
              {labels.factKey(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {numeric ? (
        <FieldPair>
          <Input inputMode="decimal" placeholder={t('min')} aria-label={t('min')} aria-invalid={(tried && lower.problem !== null) || undefined} value={min} onChange={(event) => setMin(event.target.value)} onKeyDown={onKeyDown} data-testid="filter-fact-min" />
          <Input inputMode="decimal" placeholder={t('max')} aria-label={t('max')} aria-invalid={(tried && upper.problem !== null) || undefined} value={max} onChange={(event) => setMax(event.target.value)} onKeyDown={onKeyDown} data-testid="filter-fact-max" />
        </FieldPair>
      ) : (
        <SuggestInput
          placeholder={t('factValue')}
          aria-label={t('factValue')}
          value={equals}
          onValueChange={setEquals}
          options={toOptions(factValues)}
          onPick={(option, index) => {
            captureSuggestionPicked('fact', index + 1, equals)
            add(option.value)
          }}
          onCommit={() => add()}
          commitOnBlur={false}
          onFocusChange={setFocused}
          listLabel={t('suggestions')}
          data-testid="filter-fact-value"
        />
      )}
      <Arrival>
        {inverted ? <FieldError>{t('rangeInvalid')}</FieldError> : null}
      </Arrival>
      <Arrival>
        {tried && problem ? (
          <FieldError>{t(`numberProblems.${problem}`)}</FieldError>
        ) : missing ? (
          <FieldError>{numeric ? t('factBoundMissing') : t('factValueMissing')}</FieldError>
        ) : null}
      </Arrival>
      <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => add()} data-testid="filter-fact-add">
        {t('add')}
      </Button>
    </Field>
  )
}
