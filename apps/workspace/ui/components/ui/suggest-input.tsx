'use client'

import * as React from 'react'

import { Dropping } from '@/components/motion/dropping'
import { Input } from '@/components/ui/input'
import { Listbox, ListboxOption } from '@/components/ui/listbox'

export interface SuggestOption {
  value: string
  label: string
  count?: number
  hint?: string
}

export interface SuggestInputProps extends Omit<
  React.ComponentProps<typeof Input>,
  'value' | 'onChange' | 'onKeyDown' | 'onFocus' | 'onBlur' | 'role'
> {
  value: string
  onValueChange: (value: string) => void
  options: readonly SuggestOption[]
  onPick: (option: SuggestOption, index: number) => void
  onCommit?: () => void
  commitOnBlur?: boolean
  onFocusChange?: (focused: boolean) => void
  listLabel: string
  'data-testid'?: string
}

export function SuggestInput({
  value,
  onValueChange,
  options,
  onPick,
  onCommit,
  commitOnBlur = true,
  onFocusChange,
  listLabel,
  className,
  id,
  'data-testid': testId,
  ...props
}: SuggestInputProps): React.JSX.Element {
  const generated = React.useId()
  const fieldId = id ?? `${generated}-input`
  const listId = `${generated}-list`
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  const [listed, setListed] = React.useState(options)
  if (listed !== options) {
    const held = listed[active]?.value
    setListed(options)
    setActive(held === undefined ? -1 : options.findIndex((option) => option.value === held))
  }
  const shown = open && options.length > 0

  const pick = (index: number): void => {
    const option = options[index]
    if (!option) return
    setOpen(false)
    setActive(-1)
    onPick(option, index)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      if (!shown) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setActive(-1)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return
      event.preventDefault()
      setOpen(true)
      const count = options.length
      setActive((index) =>
        event.key === 'ArrowDown' ? (index + 1) % count : index <= 0 ? count - 1 : index - 1
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (shown && active >= 0) pick(active)
      else onCommit?.()
    }
  }

  return (
    <div className="relative" data-slot="suggest-input">
      <Input
        {...props}
        id={fieldId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        className={className}
        onChange={(event) => {
          setOpen(true)
          onValueChange(event.target.value)
        }}
        onFocus={() => {
          setOpen(true)
          onFocusChange?.(true)
        }}
        onBlur={() => {
          setOpen(false)
          setActive(-1)
          onFocusChange?.(false)
          if (commitOnBlur) onCommit?.()
        }}
        onKeyDown={onKeyDown}
        data-testid={testId}
      />
      <Dropping className="absolute inset-x-0 top-full z-20 mt-1">
        {shown ? (
          <Listbox
            id={listId}
            aria-label={listLabel}
            className="shadow-lg"
            data-testid={testId ? `${testId}-options` : undefined}
          >
            {options.map((option, index) => (
              <ListboxOption
                key={option.value}
                id={`${listId}-${index}`}
                active={index === active}
                onChoose={() => pick(index)}
                className="flex-row items-start gap-2"
                data-testid={testId ? `${testId}-option` : undefined}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words">{option.label}</span>
                  {option.hint ? (
                    <span className="text-muted-foreground text-xs">{option.hint}</span>
                  ) : null}
                </span>
                {option.count !== undefined ? (
                  <span className="text-muted-foreground shrink-0 text-xs leading-5 tabular-nums">
                    {option.count}
                  </span>
                ) : null}
              </ListboxOption>
            ))}
          </Listbox>
        ) : null}
      </Dropping>
    </div>
  )
}
