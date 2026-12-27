'use client'

import { useId, type JSX } from 'react'
import type { ColorSlot, DesignJson } from '@/adapters/api/design-systems-client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { accentGround } from '@/shared/document-design/compiler/accent-ground.mjs'
import { readable } from '@/shared/document-design/compiler/color.mjs'
import { PAGE_SIZES, TEMPLATE_SLOTS } from '@/shared/document-design/compiler/slots.mjs'
import { nameSlotFile, type FileSlot } from '../lib/look-uploads'
import { LanguageRow, TitleSizeRow } from './design-language-rows'
import { ColorRow, Disclosure, FileSlotRow, NumberField, RefusalNote, isHex, type DesignProps } from './design-system-sections'
import { OwnFontRow } from './own-font-row'

const AXES = ['figures', 'corners'] as const
const GROUNDS = ['paper', 'band'] as const
const QUIET_TEXT = ['muted', 'faint'] as const
const LETTER_SLOTS = ['heading', 'body'] as const
const TEMPLATE_ROWS: readonly (readonly [FileSlot, 'assets' | 'templates', string])[] = [
  ['letterhead', 'assets', '.svg'],
  ...Object.entries(TEMPLATE_SLOTS as Record<string, string>).map(([slot, accept]) => [slot as FileSlot, 'templates', accept] as const),
]

/** Every slot these settings show, so a problem with any other is told in the save bar. */
export const MORE_ANCHORS: readonly string[] = [
  ...AXES.map((axis) => `language.${axis}`),
  ...GROUNDS.map((slot) => `color.${slot}`),
  ...LETTER_SLOTS.map((slot) => `type.${slot}`),
  ...TEMPLATE_ROWS.map(([slot, group]) => `${group}.${slot}`),
  'page',
  'name',
]

interface MoreProps extends DesignProps {
  saved: DesignJson
  busy: boolean
  onUpload: (slot: FileSlot, file: File) => void
  onAddFonts: (slot: string, files: File[]) => void
  fontsOpen: boolean
  onFontsToggle: (open: boolean) => void
}

function setGround(design: DesignJson, saved: DesignJson, ground: string, value: string): void {
  const color = design.color as Record<string, ColorSlot>
  color[ground].value = value
  const [paper, band] = GROUNDS.map((slot) => color[slot].value)
  if (![paper, band].every(isHex)) return
  for (const slot of QUIET_TEXT) color[slot].value = readable((saved.color[slot] as ColorSlot).value, [paper, band])
  const [text, accent] = [color.text.value, color.accent.value]
  if ([text, accent].every(isHex)) color.accentSoft.value = accentGround({ paper, text, accent })
}

export function DesignSystemMore({ saved, busy, onUpload, onAddFonts, fontsOpen, onFontsToggle, ...row }: MoreProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { design, editable, refusals, onChange } = row
  const refused = (...anchors: string[]) => anchors.some((anchor) => refusals.has(anchor))
  const nameId = useId()
  const page = design.page as { size: string; margin: Record<string, number> }
  return (
    <div className="divide-border divide-y pl-4" data-testid="design-system-more">
      <ul className="divide-border divide-y">
        <TitleSizeRow design={design} saved={saved} editable={editable} onChange={onChange} />
        {AXES.map((axis) => (
          <LanguageRow key={axis} axis={axis} {...row} />
        ))}
        {GROUNDS.map((slot) => (
          <ColorRow
            key={slot}
            label={t(`colors.slots.${slot}`)}
            slot={design.color[slot] as ColorSlot}
            editable={editable}
            refused={refusals.get(`color.${slot}`)}
            onChange={(value) => onChange((next) => setGround(next, saved, slot, value))}
          />
        ))}
      </ul>

      <Disclosure
        id="fonts"
        title={t('more.fonts')}
        open={fontsOpen || refused(...LETTER_SLOTS.map((slot) => `type.${slot}`))}
        onToggle={onFontsToggle}
      >
        <ul className="divide-border divide-y">
          {LETTER_SLOTS.map((slot) => (
            <OwnFontRow key={slot} slot={slot} busy={busy} onAdd={(files) => onAddFonts(slot, files)} {...row} />
          ))}
        </ul>
      </Disclosure>

      <Disclosure id="page" title={t('more.page')} open={refused('page')}>
        <RefusalNote problems={refusals.get('page')} />
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t('page.size')}</Label>
            <Select
              value={page.size}
              disabled={!editable}
              onValueChange={(value) => onChange((next) => void ((next.page as typeof page).size = value))}
            >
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
                <label key={edge} className="text-meta text-muted-foreground flex flex-col gap-1">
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
      </Disclosure>

      <Disclosure
        id="templates"
        title={t('more.templates')}
        open={refused(...TEMPLATE_ROWS.map(([slot, group]) => `${group}.${slot}`))}
      >
        <ul className="divide-border divide-y">
          {TEMPLATE_ROWS.map(([slot, group, accept]) => (
            <FileSlotRow
              key={slot}
              slot={slot}
              label={t(`files.slots.${slot}`)}
              path={design[group][slot] ?? null}
              accept={accept}
              editable={editable}
              busy={busy}
              refused={refusals.get(`${group}.${slot}`)}
              onUpload={(file) => onUpload(slot, file)}
              onRemove={() => onChange((next) => nameSlotFile(next, slot, null))}
            />
          ))}
        </ul>
      </Disclosure>

      <Disclosure id="name" title={t('more.name')} open={refused('name')}>
        <div className="flex max-w-md flex-col gap-1.5">
          <Label htmlFor={nameId} className="sr-only">
            {t('more.name')}
          </Label>
          <Input
            id={nameId}
            value={design.name}
            readOnly={!editable}
            aria-invalid={refusals.has('name') ? true : undefined}
            onChange={(event) => onChange((next) => void (next.name = event.target.value))}
          />
          <RefusalNote problems={refusals.get('name')} />
        </div>
      </Disclosure>
    </div>
  )
}
