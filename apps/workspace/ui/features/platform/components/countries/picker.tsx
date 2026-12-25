'use client'

import type { JSX } from 'react'
import { useId } from 'react'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function Picker(props: {
  label: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  why?: string
  testId?: string
}): JSX.Element {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Select value={props.value} onValueChange={props.onChange} disabled={props.disabled}>
        <SelectTrigger id={id} className="w-full" data-testid={props.testId}>
          <SelectValue placeholder={props.placeholder} />
        </SelectTrigger>
        <SelectContent>
          {props.options.map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {props.why ? <FieldDescription>{props.why}</FieldDescription> : null}
    </Field>
  )
}
