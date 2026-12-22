'use client'

import { useId, type JSX } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LANGUAGE, languageOf } from '@/shared/document-design/compiler/language.mjs'
import { axesOf, choiceOf, withChoice } from '../lib/design-language'
import { lookDrawing, sheetScale } from '../lib/look-drawing'
import { RefusalNote, SETTING_ROW, type DesignProps } from './design-system-sections'

const TILE_WIDTH = 96
const ROWS = [0, 1, 2, 3] as const

/** One choice, drawn small in the look's own colours and typeface. */
function ChoiceDrawing({ axis, design }: { axis: string; design: DesignProps['design'] }): JSX.Element {
  const { color, title, figure, tables, face } = lookDrawing(design)
  const { corners } = languageOf(design)
  if (axis === 'titles') return <span className="text-2xl leading-none" style={title}>Aa</span>
  if (axis === 'accent')
    return (
      <span className="flex w-full flex-col gap-1.5 px-3 text-left leading-none" style={face('body')}>
        <span className="text-[11px]" style={title}>Aa</span>
        <span className="text-lg leading-none tabular-nums" style={figure}>148</span>
        <span className="flex items-center gap-1">
          <span className="size-1.5" style={{ backgroundColor: color('accent') }} />
          <span className="h-px w-8" style={{ backgroundColor: color('muted') }} />
        </span>
      </span>
    )
  if (axis === 'corners')
    return (
      <span
        className="h-8 w-14 border"
        style={{ backgroundColor: color('band'), borderColor: color('lineStrong'), borderRadius: corners === 'round' ? 6 : 0 }}
      />
    )
  const line = color(tables === 'grid' ? 'lineStrong' : 'line')
  return (
    <span className="flex w-16 flex-col" style={{ border: tables === 'grid' ? `1px solid ${line}` : undefined }}>
      {ROWS.map((row) => (
        <span
          key={row}
          className="flex h-2.5"
          style={{
            backgroundColor: tables === 'bands' && row % 2 === 1 ? color('band') : undefined,
            borderBottom: row === 0 ? `1.5px solid ${color('ink')}` : tables === 'bands' || row === 3 ? undefined : `1px solid ${line}`,
          }}
        >
          <span className="w-2/3" style={{ borderRight: tables === 'grid' ? `1px solid ${line}` : undefined }} />
        </span>
      ))}
    </span>
  )
}

/** The office's design language: four choices, each of them good, and its own words for the rest. */
export function DesignLanguageRows({
  design,
  editable,
  refusals,
  onChange,
  words,
  onWords,
}: DesignProps & { words: string; onWords: (words: string) => void }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  return (
    <div className="divide-border border-border divide-y border-t" data-testid="design-language">
      {axesOf(design).map((axis) => (
        <fieldset key={axis} disabled={!editable} className={SETTING_ROW}>
          <legend className="sr-only">{t(`language.${axis}.title`)}</legend>
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden className="min-w-0 flex-1 text-sm font-medium max-sm:basis-full">{t(`language.${axis}.title`)}</span>
            <div className="flex gap-2 max-sm:w-full">
              {LANGUAGE[axis].map((option) => (
                <label key={option} className="group flex w-24 cursor-pointer flex-col items-center gap-1 has-disabled:cursor-default max-sm:w-auto max-sm:flex-1">
                  <input
                    type="radio"
                    className="peer sr-only"
                    name={`${id}-${axis}`}
                    value={option}
                    checked={choiceOf(design, axis) === option}
                    data-attr="appearance-language-pick"
                    onChange={() => onChange((next) => void Object.assign(next, withChoice(next, axis, option)))}
                  />
                  <span
                    aria-hidden
                    className="border-border peer-checked:border-foreground peer-checked:ring-foreground peer-focus-visible:outline-ring flex h-16 w-full items-center justify-center overflow-hidden rounded-md border transition-[border-color,box-shadow,scale] duration-quick peer-checked:ring-1 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 active:not-group-has-disabled:scale-[0.97] motion-reduce:transition-none"
                    style={{ ...sheetScale(TILE_WIDTH), backgroundColor: lookDrawing(design).color('paper') }}
                  >
                    <ChoiceDrawing axis={axis} design={withChoice(design, axis, option)} />
                  </span>
                  <span className="text-meta text-muted-foreground peer-checked:text-foreground text-center">{t(`language.${axis}.${option}`)}</span>
                </label>
              ))}
            </div>
          </div>
          <RefusalNote problems={refusals.get(`language.${axis}`)} />
        </fieldset>
      ))}
      {editable || words ? (
        <div className={SETTING_ROW}>
          <Label htmlFor={`${id}-words`}>{t('language.words.title')}</Label>
          <Textarea
            id={`${id}-words`}
            className="min-h-24 text-sm"
            placeholder={t('language.words.example')}
            value={words}
            readOnly={!editable}
            aria-invalid={refusals.get('readme') ? true : undefined}
            onChange={(event) => onWords(event.target.value)}
          />
          <RefusalNote problems={refusals.get('readme')} />
        </div>
      ) : null}
    </div>
  )
}
