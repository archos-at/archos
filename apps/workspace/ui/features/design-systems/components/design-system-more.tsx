'use client'

import { useId, useRef, type ChangeEvent, type JSX } from 'react'
import type { ColorSlot, FaceSlot } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionLabel } from '@/components/ui/section-label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import {
  COLOR_SLOTS,
  FACE_SLOTS,
  PAGE_SIZES,
  PRINT_SIZES,
  SLIDE_SIZES,
  TEMPLATE_SLOTS,
} from '@/shared/document-design/compiler/slots.mjs'
import { BASIC_COLOR_SLOTS } from './design-system-basics'
import {
  ColorRow,
  Disclosure,
  FileSlotRow,
  NumberField,
  RefusalNote,
  type DesignProps,
} from './design-system-sections'

const FONT_KEYS = ['400', '400italic', '500', '600', '700'] as const
const MORE_COLOR_SLOTS = COLOR_SLOTS.filter(
  (slot) => !(BASIC_COLOR_SLOTS as readonly string[]).includes(slot)
)
const TEMPLATE_ROWS = [
  ['letterhead', 'assets', '.svg'] as const,
  ...Object.entries(TEMPLATE_SLOTS).map(([slot, accept]) => [slot, 'templates', accept] as const),
]

type TypeSizes = {
  print: Record<string, { size: number; leading: number }>
  slide: Record<string, number>
}

interface MoreProps extends DesignProps {
  readme: string
  onReadme: (readme: string) => void
  busy: boolean
  onUpload: (slot: string, file: File) => void
  onAddFont: (slot: string, key: string, file: File) => void
  /** The person asked to change a font from the basics. */
  fontsOpen: boolean
}

export function DesignSystemMore(props: MoreProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { design, editable, refusals, onChange, readme, onReadme, busy, onUpload, fontsOpen } =
    props
  const refused = (...anchors: string[]) => anchors.some((anchor) => refusals.has(anchor))
  const nameId = useId()
  const rulesId = useId()
  const series = (design.color.series ?? []) as ColorSlot[]
  const type = design.type as unknown as TypeSizes
  const page = design.page as { size: string; margin: Record<string, number> }
  return (
    <Card data-testid="design-system-more">
      <CardHeader>
        <CardTitle>{t('more.title')}</CardTitle>
        <CardDescription>{t('more.description')}</CardDescription>
      </CardHeader>
      <CardContent className="divide-border divide-y">
        <Disclosure
          id="colors"
          title={t('more.colors')}
          hint={t('more.colorsHint')}
          open={refused(...MORE_COLOR_SLOTS.map((slot) => `color.${slot}`), 'color.series')}
        >
          <p className="text-meta text-muted-foreground">{t('colors.description')}</p>
          <ul className="divide-border divide-y">
            {MORE_COLOR_SLOTS.map((slot) => (
              <ColorRow
                key={slot}
                label={t(`colors.slots.${slot}`)}
                slot={design.color[slot] as ColorSlot}
                editable={editable}
                refused={refusals.get(`color.${slot}`)}
                onChange={(value) =>
                  onChange((next) => void ((next.color[slot] as ColorSlot).value = value))
                }
              />
            ))}
          </ul>
          <SectionLabel as="h4">{t('colors.slots.series')}</SectionLabel>
          <RefusalNote problems={refusals.get('color.series')} />
          <ul className="divide-border divide-y">
            {series.map((entry, index) => (
              <ColorRow
                key={index}
                label={t('colors.seriesItem', { index: index + 1 })}
                slot={entry}
                editable={editable}
                refused={undefined}
                onChange={(value) =>
                  onChange((next) => void ((next.color.series as ColorSlot[])[index].value = value))
                }
              />
            ))}
          </ul>
        </Disclosure>

        <Disclosure
          id="fonts"
          title={t('more.fonts')}
          hint={t('more.fontsHint')}
          open={fontsOpen || refused(...FACE_SLOTS.map((slot) => `type.${slot}`))}
        >
          <p className="text-meta text-muted-foreground">{t('type.description')}</p>
          <div className="divide-border divide-y">
            {FACE_SLOTS.map((slot) => (
              <FaceBlock key={slot} slot={slot} {...props} />
            ))}
          </div>
        </Disclosure>

        <Disclosure
          id="sizes"
          title={t('more.sizes')}
          hint={t('more.sizesHint')}
          open={refused('type.print', 'type.slide')}
        >
          <SectionLabel as="h4">{t('type.print')}</SectionLabel>
          <RefusalNote problems={refusals.get('type.print')} />
          <ul className="divide-border divide-y">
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
                    onChange={(value) =>
                      onChange(
                        (next) =>
                          void ((next.type as unknown as TypeSizes).print[slot].size = value)
                      )
                    }
                  />
                  <NumberField
                    label={t('type.leading', { slot: label })}
                    value={type.print[slot].leading}
                    step={0.05}
                    editable={editable}
                    onChange={(value) =>
                      onChange(
                        (next) =>
                          void ((next.type as unknown as TypeSizes).print[slot].leading = value)
                      )
                    }
                  />
                </li>
              )
            })}
          </ul>
          <SectionLabel as="h4">{t('type.slide')}</SectionLabel>
          <RefusalNote problems={refusals.get('type.slide')} />
          <ul className="divide-border divide-y">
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
                    onChange={(value) =>
                      onChange(
                        (next) => void ((next.type as unknown as TypeSizes).slide[slot] = value)
                      )
                    }
                  />
                </li>
              )
            })}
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
                onValueChange={(value) =>
                  onChange((next) => void ((next.page as typeof page).size = value))
                }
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
                      onChange={(value) =>
                        onChange((next) => void ((next.page as typeof page).margin[edge] = value))
                      }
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
          hint={t('more.templatesHint')}
          open={refused('files', ...TEMPLATE_ROWS.map(([slot, group]) => `${group}.${slot}`))}
        >
          <RefusalNote problems={refusals.get('files')} />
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
                onRemove={() => onChange((next) => void (next[group][slot] = null))}
              />
            ))}
          </ul>
        </Disclosure>

        <Disclosure
          id="rules"
          title={t('more.rules')}
          hint={t('more.rulesHint')}
          open={refused('readme', 'name')}
        >
          <div className="flex max-w-md flex-col gap-1.5">
            <Label htmlFor={nameId}>{t('more.name')}</Label>
            <Input
              id={nameId}
              value={design.name}
              readOnly={!editable}
              aria-invalid={refusals.get('name') ? true : undefined}
              onChange={(event) => onChange((next) => void (next.name = event.target.value))}
            />
            <RefusalNote problems={refusals.get('name')} />
          </div>
          <Label htmlFor={rulesId} className="sr-only">
            {t('rules.label')}
          </Label>
          <Textarea
            id={rulesId}
            className="min-h-48 text-sm"
            value={readme}
            readOnly={!editable}
            aria-invalid={refusals.get('readme') ? true : undefined}
            onChange={(event) => onReadme(event.target.value)}
          />
          <RefusalNote problems={refusals.get('readme')} />
        </Disclosure>
      </CardContent>
    </Card>
  )
}

function FaceBlock({
  design,
  editable,
  refusals,
  onChange,
  slot,
  onAddFont,
}: MoreProps & { slot: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const face = (design.type as Record<string, FaceSlot>)[slot]
  const ids = { family: useId(), fallback: useId(), licence: useId(), embed: useId() }
  const fileInput = useRef<HTMLInputElement>(null)
  const pendingKey = useRef<string>('400')
  const set = (change: (face: FaceSlot) => void) =>
    onChange((next) => change((next.type as Record<string, FaceSlot>)[slot]))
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
      <h4 className="text-name">{t(`type.slots.${slot}`)}</h4>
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
      <SectionLabel as="h4">{t('type.files')}</SectionLabel>
      <ul className="divide-border divide-y">
        {Object.entries(face.files).map(([key, path]) => (
          <li key={key} className="flex items-center gap-3 py-2 text-sm">
            <span className="text-muted-foreground w-20 shrink-0 tabular-nums">{key}</span>
            <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
              {path.split('/').pop()}
            </span>
            {editable ? (
              <Button
                data-attr="appearance-font-file-replace"
                size="sm"
                variant="ghost"
                onClick={() => pick(key)}
              >
                {t('type.replaceFile')}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          {FONT_KEYS.filter((key) => !(key in face.files)).map((key) => (
            <Button
              key={key}
              data-attr="appearance-font-file-add"
              size="sm"
              variant="secondary"
              onClick={() => pick(key)}
            >
              {t('type.addFile')} · {key}
            </Button>
          ))}
          <input
            ref={fileInput}
            type="file"
            accept=".ttf,.otf"
            className="hidden"
            onChange={chosen}
            data-testid={`font-input-${slot}`}
          />
        </div>
      ) : null}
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
            onCheckedChange={(checked) =>
              set((next) => void (next.licence.embed = checked === true))
            }
          />
          <Label htmlFor={ids.embed} className="text-sm font-normal">
            {t('type.embed')}
          </Label>
        </div>
      </div>
    </div>
  )
}
