'use client'

import { useId, type JSX } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LANGUAGE } from '@/shared/document-design/compiler/language.mjs'
import { axesOf, choiceOf, withChoice } from '../lib/design-language'
import { lookDrawing, sheetScale, type LookDrawing } from '../lib/look-drawing'
import { TITLE_SIZES, titleSizeOf, withTitleSize, type TitleSize } from '../lib/title-size'
import { RefusalNote, SETTING_ROW, type DesignProps } from './design-system-sections'

const TILE_WIDTH = 96
const ROWS = [0, 1, 2, 3] as const
const TITLE_DRAWN = ['0.95rem', '1.35rem', '1.9rem'] as const

const Line = ({ look, width, slot = 'lineStrong' }: { look: LookDrawing; width: string; slot?: string }): JSX.Element => (
  <span className="h-px" style={{ width, backgroundColor: look.color(slot) }} />
)

const DRAWINGS: Readonly<Record<string, (look: LookDrawing) => JSX.Element>> = {
  titles: ({ title }) => <span className="text-2xl leading-none" style={title}>Aa</span>,
  align: (look) => (
    <span className="flex w-full flex-col gap-1.5 px-3.5 leading-none" style={{ alignItems: look.centred ? 'center' : 'flex-start' }}>
      <span className="text-sm leading-none" style={look.title}>Aa</span>
      {['100%', '100%', '70%'].map((width, index) => (
        <span key={index} className="flex w-full"><Line look={look} width={width} /></span>
      ))}
    </span>
  ),
  accent: (look) => (
    <span className="flex w-full flex-col gap-1.5 px-3 text-left leading-none" style={look.face('body')}>
      <span className="text-[13px]" style={{ ...look.title, textAlign: undefined }}>Aa</span>
      <span className="text-base leading-none tabular-nums" style={look.figure}>148</span>
      <span className="flex items-center gap-1 text-[13px] leading-none">
        <span style={look.finding.word}>!</span>
        <Line look={look} width="2rem" />
      </span>
    </span>
  ),
  tables: ({ tables, color, tableHead, headRule }) => {
    const grid = tables === 'grid'
    const line = `1px solid ${color(grid ? 'lineStrong' : 'line')}`
    return (
      <span className="flex w-14 flex-col" style={{ border: grid ? line : undefined }}>
        {ROWS.map((row) => (
          <span
            key={row}
            className="flex h-2.5"
            style={{
              backgroundColor: row === 0 ? tableHead.backgroundColor : tables === 'bands' && row % 2 === 1 ? color('band') : undefined,
              borderBottom: row === 0 ? (headRule ? `1.5px solid ${color(tables === 'head' ? 'lineStrong' : 'ink')}` : undefined) : tables === 'bands' || (grid && row === 3) ? undefined : line,
            }}
          >
            <span className="w-2/3" style={{ borderRight: grid ? line : undefined }} />
          </span>
        ))}
      </span>
    )
  },
  logo: ({ color, logo }) => (
    <span className="relative h-12 w-[34px] border" style={{ borderColor: color('lineStrong') }}>
      <span className="absolute h-1.5 w-3" style={{ backgroundColor: color('ink'), [logo.edge]: 4, [logo.side]: 4 }} />
    </span>
  ),
  figures: ({ color, figure, figureBand }) => (
    <span className="flex w-16 justify-center py-2 text-lg leading-none tabular-nums" style={{ ...figure, backgroundColor: figureBand ? color('band') : undefined }}>
      148
    </span>
  ),
  corners: ({ color, corner }) => (
    <span className="h-8 w-14 border" style={{ backgroundColor: color('band'), borderColor: color('lineStrong'), borderRadius: corner === '0' ? 0 : 6 }} />
  ),
}

/** One of the look's choices, each option drawn small in the look's own colours and typeface. */
export function LanguageRow({ axis, design, editable, refusals, onChange }: DesignProps & { axis: string }): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  if (!axesOf(design).includes(axis)) return null
  return (
    <ChoiceRow
      name={axis}
      title={t(`language.${axis}.title`)}
      options={LANGUAGE[axis].map((option) => ({ option, label: t(`language.${axis}.${option}`), look: withChoice(design, axis, option) }))}
      drawing={DRAWINGS[axis]}
      chosen={choiceOf(design, axis)}
      editable={editable}
      refused={refusals.get(`language.${axis}`)}
      onPick={(option) => onChange((next) => void Object.assign(next, withChoice(next, axis, option)))}
    />
  )
}

/** How large titles are, in steps a person can tell apart. */
export function TitleSizeRow({ design, saved, editable, onChange }: Omit<DesignProps, 'refusals'> & { saved: DesignJson }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  return (
    <ChoiceRow
      name="title-size"
      title={t('titleSize.title')}
      options={TITLE_SIZES.map((option) => ({ option, label: t(`titleSize.${option}`), look: withTitleSize(design, option, saved) }))}
      drawing={({ title }, at) => <span className="leading-none" style={{ ...title, fontSize: TITLE_DRAWN[at] }}>Aa</span>}
      chosen={titleSizeOf(design)}
      editable={editable}
      refused={undefined}
      onPick={(option) => onChange((next) => void Object.assign(next, withTitleSize(next, option as TitleSize, saved)))}
    />
  )
}

interface ChoiceRowProps {
  name: string
  title: string
  options: readonly { option: string; label: string; look: DesignJson }[]
  drawing: (look: LookDrawing, at: number) => JSX.Element
  chosen: string
  editable: boolean
  refused: readonly string[] | undefined
  onPick: (option: string) => void
}

function ChoiceRow({ name, title, options, drawing, chosen, editable, refused, onPick }: ChoiceRowProps): JSX.Element {
  const id = useId()
  return (
    <li className={SETTING_ROW}>
      <fieldset disabled={!editable} className="flex flex-col gap-2">
        <legend className="sr-only">{title}</legend>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span aria-hidden className="min-w-0 flex-1 text-sm font-medium max-sm:basis-full">{title}</span>
          <div className="flex gap-2.5 max-sm:w-full">
            {options.map(({ option, label, look }, at) => (
              <label key={option} className="group flex w-20 cursor-pointer flex-col items-center gap-1 has-disabled:cursor-default max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
                <input
                  type="radio"
                  className="peer sr-only"
                  name={`${id}-${name}`}
                  value={option}
                  checked={chosen === option}
                  data-attr="appearance-language-pick"
                  onChange={() => onPick(option)}
                />
                <span
                  aria-hidden
                  className="border-border peer-checked:ring-foreground ring-offset-background peer-focus-visible:outline-ring flex h-16 w-full items-center justify-center overflow-hidden rounded-md border transition-[box-shadow,scale] duration-quick peer-checked:ring-2 peer-checked:ring-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 active:not-group-has-disabled:scale-[0.97] motion-reduce:transition-none"
                  style={{ ...sheetScale(TILE_WIDTH), backgroundColor: lookDrawing(look).color('paper') }}
                >
                  {drawing(lookDrawing(look), at)}
                </span>
                <span className="text-meta text-muted-foreground peer-checked:text-foreground text-center">{label}</span>
              </label>
            ))}
          </div>
        </div>
        <RefusalNote problems={refused} />
      </fieldset>
    </li>
  )
}

/** What the office wants beyond the choices, said the way it would tell a new colleague. */
export function OwnWordsRow({ editable, refusals, words, onWords }: Pick<DesignProps, 'editable' | 'refusals'> & {
  words: string
  onWords: (words: string) => void
}): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  if (!editable && !words) return null
  return (
    <div className={SETTING_ROW}>
      <Label htmlFor={id}>{t('language.words.title')}</Label>
      <Textarea
        id={id}
        className="min-h-24 text-sm"
        placeholder={t('language.words.example')}
        value={words}
        readOnly={!editable}
        aria-describedby={`${id}-where`}
        aria-invalid={refusals.get('readme') ? true : undefined}
        onChange={(event) => onWords(event.target.value)}
      />
      <p id={`${id}-where`} className="text-meta text-muted-foreground">{t('language.words.where')}</p>
      <RefusalNote problems={refusals.get('readme')} />
    </div>
  )
}
