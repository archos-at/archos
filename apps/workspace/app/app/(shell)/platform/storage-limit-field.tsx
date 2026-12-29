'use client'

import type { FC } from 'react'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupText } from '@/components/ui/input-group'

export const LimitField: FC<{
  id: string
  label: string
  ariaLabel: string
  unit: string
  placeholder: string
  value: string
  error: string | null
  autoFocus?: boolean
  onChange: (value: string) => void
  onCancel: () => void
}> = ({ id, label, ariaLabel, unit, placeholder, value, error, autoFocus, onChange, onCancel }) => (
  <Field className="w-40 flex-none gap-1">
    <FieldLabel htmlFor={id} className="text-muted-foreground text-xs font-medium">
      {label}
    </FieldLabel>
    <InputGroup>
      <Input
        id={id}
        autoFocus={autoFocus}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        className="pr-10 tabular-nums"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
        }}
      />
      <InputGroupAddon align="end" className="right-3">
        <InputGroupText>{unit}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  </Field>
)
