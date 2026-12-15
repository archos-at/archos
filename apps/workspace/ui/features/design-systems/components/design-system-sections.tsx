'use client'

import { useId, useRef, type ChangeEvent, type JSX, type ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionLabel } from '@/components/ui/section-label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import {
  ASSET_SLOTS,
  COLOR_SLOTS,
  FACE_SLOTS,
  PAGE_SIZES,
  PRINT_SIZES,
  SLIDE_SIZES,
  TEMPLATE_SLOTS,
} from '@/shared/document-design/compiler/slots.mjs'
import { refusalSentence } from '../lib/refusal-sentence'

export type Refusals = ReadonlyMap<string, readonly string[]>

export const FILE_SLOT_PATHS: Readonly<Record<string, string>> = {
  logo: 'assets/logo.svg',
  letterhead: 'assets/letterhead.svg',
  docx: 'templates/report.dotx',
  pptx: 'templates/deck.potx',
  xlsx: 'templates/sheet.xltx',
}

const FONT_KEYS = ['400', '400italic', '500', '600', '700'] as const

/** Every slot a refusal can name, so `anchorOf` places it beside that slot. */
export const SLOT_ANCHORS: readonly string[] = [
  'name',
  ...COLOR_SLOTS.map((slot) => `color.${slot}`),
  'color.series',
  ...FACE_SLOTS.map((slot) => `type.${slot}`),
  'type.print',
  'type.slide',
  'page',
  ...ASSET_SLOTS.map((slot) => `assets.${slot}`),
  ...Object.keys(TEMPLATE_SLOTS).map((slot) => `templates.${slot}`),
]

export function RefusalNote({ problems }: { problems: readonly string[] | undefined }): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  if (!problems || problems.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5" data-testid="design-system-refusal">
      {problems.map((problem) => (
        <li key={problem} className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium">{refusalSentence(t, problem)}</p>
            <details className="text-muted-foreground">
              <summary className="cursor-pointer select-none">{t('refused.details')}</summary>
              <code className="break-words font-mono text-[11px]">{problem}</code>
            </details>
          </div>
        </li>
      ))}
    </ul>
  )
}

function Section({ title, description, children, id }: { title: string; description?: string; children: ReactNode; id: string }): JSX.Element {
  return (
    <Card data-testid={`design-system-section-${id}`}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  )
}

interface ColorRowProps {
  label: string
  slot: ColorSlot
  editable: boolean
  refused: readonly string[] | undefined
  onChange: (value: string) => void
}

function ColorRow({ label, slot, editable, refused, onChange }: ColorRowProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  const valid = /^#[0-9a-fA-F]{6}$/.test(slot.value)
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="min-w-0 flex-1">
        <Label htmlFor={id} className="text-name">
          {label}
        </Label>
        <p className="text-meta text-muted-foreground">{slot.usage}</p>
        <RefusalNote problems={refused} />
      </div>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={t('colors.picker', { slot: label })}
          className="size-8 shrink-0 cursor-pointer rounded-control shadow-press disabled:cursor-default"
          value={valid ? slot.value.toLowerCase() : undefined}
          disabled={!editable}
          onChange={(event) => onChange(event.target.value)}
        />
        <Input
          id={id}
          aria-label={t('colors.hex', { slot: label })}
          aria-invalid={refused ? true : undefined}
          className="w-28 font-mono"
          value={slot.value}
          readOnly={!editable}
          onChange={(event) => onChange(event.target.value.trim())}
        />
      </div>
    </li>
  )
}

interface DesignProps {
  design: DesignJson
  editable: boolean
  refusals: Refusals
  onChange: (change: (design: DesignJson) => void) => void
}

export function NameSection({ design, editable, refusals, onChange }: DesignProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  return (
    <div className="flex max-w-md flex-col gap-1.5">
      <Label htmlFor={id}>{t('name')}</Label>
      <Input
        id={id}
        value={design.name}
        readOnly={!editable}
        aria-invalid={refusals.get('name') ? true : undefined}
        onChange={(event) => onChange((next) => void (next.name = event.target.value))}
      />
      <RefusalNote problems={refusals.get('name')} />
    </div>
  )
}

export function ColorsSection({ design, editable, refusals, onChange }: DesignProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const series = (design.color.series ?? []) as ColorSlot[]
  return (
    <Section id="colors" title={t('colors.title')} description={t('colors.description')}>
      <ul className="divide-y divide-border">
        {COLOR_SLOTS.map((slot) => (
          <ColorRow
            key={slot}
            label={t(`colors.slots.${slot}`)}
            slot={design.color[slot] as ColorSlot}
            editable={editable}
            refused={refusals.get(`color.${slot}`)}
            onChange={(value) => onChange((next) => void ((next.color[slot] as ColorSlot).value = value))}
          />
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <SectionLabel as="h3">{t('colors.slots.series')}</SectionLabel>
        <RefusalNote problems={refusals.get('color.series')} />
        <ul className="divide-y divide-border">
          {series.map((entry, index) => (
            <ColorRow
              key={index}
              label={t('colors.seriesItem', { index: index + 1 })}
              slot={entry}
              editable={editable}
              refused={undefined}
              onChange={(value) => onChange((next) => void ((next.color.series as ColorSlot[])[index].value = value))}
            />
          ))}
        </ul>
      </div>
    </Section>
  )
}

interface FaceProps extends DesignProps {
  slot: string
  onAddFont: (slot: string, key: string, file: File) => void
}

function FaceBlock({ design, editable, refusals, onChange, slot, onAddFont }: FaceProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const face = (design.type as Record<string, FaceSlot>)[slot]
  const ids = { family: useId(), fallback: useId(), licence: useId(), embed: useId() }
  const fileInput = useRef<HTMLInputElement>(null)
  const pendingKey = useRef<string>('400')
  const set = (change: (face: FaceSlot) => void) => onChange((next) => change((next.type as Record<string, FaceSlot>)[slot]))
  const pick = (key: string) => {
    pendingKey.current = key
    fileInput.current?.click()
  }
  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onAddFont(slot, pendingKey.current, file)
  }
  const refused = refusals.get(`type.${slot}`)
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0" data-testid={`design-system-face-${slot}`}>
      <h3 className="text-name">{t(`type.slots.${slot}`)}</h3>
      <p className="text-meta text-muted-foreground">{face.usage}</p>
      <RefusalNote problems={refused} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.family}>{t('type.family')}</Label>
          <Input
            id={ids.family}
            value={face.family}
            readOnly={!editable}
            aria-invalid={refused ? true : undefined}
            onChange={(event) => set((next) => void (next.family = event.target.value))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>{t('type.weight')}</Label>
          <Select
            value={String(face.weight)}
            disabled={!editable}
            onValueChange={(value) => set((next) => void (next.weight = Number(value)))}
          >
            <SelectTrigger className="w-full" aria-label={t('type.weight')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.keys(face.files)
                .filter((key) => /^\d+$/.test(key))
                .map((key) => (
                  <SelectItem key={key} value={key}>
                    {key}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.fallback}>{t('type.fallback')}</Label>
          <Input
            id={ids.fallback}
            value={face.officeFallback}
            readOnly={!editable}
            onChange={(event) => set((next) => void (next.officeFallback = event.target.value))}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <SectionLabel as="h4">{t('type.files')}</SectionLabel>
        <ul className="divide-y divide-border">
          {Object.entries(face.files).map(([key, path]) => (
            <li key={key} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{key}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{path}</span>
              {editable ? (
                <Button size="sm" variant="ghost" onClick={() => pick(key)}>
                  {t('type.replaceFile')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {editable ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {FONT_KEYS.filter((key) => !(key in face.files)).map((key) => (
              <Button key={key} size="sm" variant="secondary" onClick={() => pick(key)}>
                {t('type.addFile')} · {key}
              </Button>
            ))}
            <input ref={fileInput} type="file" accept=".ttf,.otf" className="hidden" onChange={chosen} data-testid={`font-input-${slot}`} />
          </div>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.licence}>{t('type.licence')}</Label>
          <Input
            id={ids.licence}
            value={face.licence.name}
            readOnly={!editable}
            onChange={(event) => set((next) => void (next.licence.name = event.target.value))}
          />
        </div>
        <div className="flex items-center gap-2 pb-2">
          <Checkbox
            id={ids.embed}
            checked={face.licence.embed}
            disabled={!editable}
            onCheckedChange={(checked) => set((next) => void (next.licence.embed = checked === true))}
          />
          <Label htmlFor={ids.embed} className="text-sm font-normal">
            {t('type.embed')}
          </Label>
        </div>
      </div>
    </div>
  )
}

function NumberField({
  label,
  value,
  editable,
  step,
  onChange,
}: {
  label: string
  value: number
  editable: boolean
  step: number
  onChange: (value: number) => void
}): JSX.Element {
  return (
    <Input
      type="number"
      aria-label={label}
      className="w-20 tabular-nums"
      value={Number.isFinite(value) ? value : ''}
      step={step}
      min={0}
      readOnly={!editable}
      onChange={(event) => onChange(event.target.value === '' ? Number.NaN : Number(event.target.value))}
    />
  )
}

export function TypeSection({ onAddFont, ...props }: DesignProps & { onAddFont: FaceProps['onAddFont'] }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { design, editable, refusals, onChange } = props
  const type = design.type as {
    print: Record<string, { size: number; leading: number }>
    slide: Record<string, number>
  }
  return (
    <Section id="type" title={t('type.title')} description={t('type.description')}>
      <div className="divide-y divide-border">
        {FACE_SLOTS.map((slot) => (
          <FaceBlock key={slot} slot={slot} onAddFont={onAddFont} {...props} />
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <SectionLabel as="h3">{t('type.print')}</SectionLabel>
        <RefusalNote problems={refusals.get('type.print')} />
        <ul className="divide-y divide-border">
          {PRINT_SIZES.map((slot) => {
            const label = t(`type.printSlots.${slot}`)
            return (
              <li key={slot} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">{label}</span>
                <NumberField
                  label={t('type.size', { slot: label })}
                  value={type.print[slot].size}
                  step={0.5}
                  editable={editable}
                  onChange={(value) => onChange((next) => void ((next.type as typeof type).print[slot].size = value))}
                />
                <NumberField
                  label={t('type.leading', { slot: label })}
                  value={type.print[slot].leading}
                  step={0.05}
                  editable={editable}
                  onChange={(value) => onChange((next) => void ((next.type as typeof type).print[slot].leading = value))}
                />
              </li>
            )
          })}
        </ul>
      </div>
      <div className="flex flex-col gap-2">
        <SectionLabel as="h3">{t('type.slide')}</SectionLabel>
        <RefusalNote problems={refusals.get('type.slide')} />
        <ul className="divide-y divide-border">
          {SLIDE_SIZES.map((slot) => {
            const label = t(`type.slideSlots.${slot}`)
            return (
              <li key={slot} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">{label}</span>
                <NumberField
                  label={t('type.size', { slot: label })}
                  value={type.slide[slot]}
                  step={1}
                  editable={editable}
                  onChange={(value) => onChange((next) => void ((next.type as typeof type).slide[slot] = value))}
                />
              </li>
            )
          })}
        </ul>
      </div>
    </Section>
  )
}

export function PageSection({ design, editable, refusals, onChange }: DesignProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const page = design.page as { size: string; margin: Record<string, number> }
  return (
    <Section id="page" title={t('page.title')}>
      <RefusalNote problems={refusals.get('page')} />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <Label>{t('page.size')}</Label>
          <Select value={page.size} disabled={!editable} onValueChange={(value) => onChange((next) => void ((next.page as typeof page).size = value))}>
            <SelectTrigger className="w-32" aria-label={t('page.size')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.keys(PAGE_SIZES).map((size) => (
                <SelectItem key={size} value={size}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{t('page.margin')}</legend>
          <div className="flex gap-3">
            {(['top', 'side', 'bottom'] as const).map((edge) => (
              <label key={edge} className="flex flex-col gap-1 text-meta text-muted-foreground">
                {t(`page.margins.${edge}`)}
                <NumberField
                  label={t(`page.margins.${edge}`)}
                  value={page.margin[edge]}
                  step={1}
                  editable={editable}
                  onChange={(value) => onChange((next) => void ((next.page as typeof page).margin[edge] = value))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </Section>
  )
}

export function RulesSection({
  readme,
  editable,
  refusals,
  onChange,
}: {
  readme: string
  editable: boolean
  refusals: Refusals
  onChange: (readme: string) => void
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  return (
    <Section id="rules" title={t('rules.title')} description={t('rules.description')}>
      <Label htmlFor={id} className="sr-only">
        {t('rules.label')}
      </Label>
      <Textarea
        id={id}
        className="min-h-48 font-mono text-xs"
        value={readme}
        readOnly={!editable}
        aria-invalid={refusals.get('readme') ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <RefusalNote problems={refusals.get('readme')} />
    </Section>
  )
}

interface FilesProps extends DesignProps {
  busy: boolean
  onUpload: (slot: string, file: File) => void
}

function FileSlotRow({ slot, path, accept, editable, busy, refused, onUpload, onRemove }: {
  slot: string
  path: string | null
  accept: string
  editable: boolean
  busy: boolean
  refused: readonly string[] | undefined
  onUpload: (file: File) => void
  onRemove: () => void
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const input = useRef<HTMLInputElement>(null)
  return (
    <li className="flex flex-col gap-1 py-3" data-testid={`design-system-file-${slot}`}>
      <div className="flex items-center gap-3">
        <span className="text-name min-w-0 flex-1">{t(`files.slots.${slot}`)}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{path ?? t('files.none')}</span>
        {editable ? (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
              {path ? t('files.replace') : t('files.upload')}
            </Button>
            {path ? (
              <Button size="sm" variant="ghost" disabled={busy} onClick={onRemove}>
                {t('files.remove')}
              </Button>
            ) : null}
            <input
              ref={input}
              type="file"
              accept={accept}
              className="hidden"
              data-testid={`file-input-${slot}`}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) onUpload(file)
              }}
            />
          </>
        ) : null}
      </div>
      <RefusalNote problems={refused} />
    </li>
  )
}

export function FilesSection({ design, editable, refusals, onChange, busy, onUpload }: FilesProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const rows = [
    ...ASSET_SLOTS.map((slot) => ({ slot, group: 'assets' as const, accept: '.svg' })),
    ...Object.entries(TEMPLATE_SLOTS).map(([slot, accept]) => ({ slot, group: 'templates' as const, accept })),
  ]
  return (
    <Section id="files" title={t('files.title')} description={t('files.description')}>
      <RefusalNote problems={refusals.get('files')} />
      <ul className="divide-y divide-border">
        {rows.map(({ slot, group, accept }) => (
          <FileSlotRow
            key={slot}
            slot={slot}
            path={design[group][slot] ?? null}
            accept={accept}
            editable={editable}
            busy={busy}
            refused={refusals.get(`${group}.${slot}`)}
            onUpload={(file) => onUpload(slot, file)}
            onRemove={() => onChange((next) => void (next[group][slot] = null))}
          />
        ))}
      </ul>
    </Section>
  )
}
