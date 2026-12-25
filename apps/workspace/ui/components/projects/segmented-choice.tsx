import type { JSX } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export function SegmentedChoice({
  value,
  onChange,
  options,
  labelledBy,
  disabled,
  required,
}: {
  value: string
  onChange: (value: string) => void
  options: ReadonlyArray<{ value: string; label: string }>
  labelledBy: string
  disabled: boolean
  required?: boolean
}): JSX.Element {
  return (
    <ToggleGroup
      type="single"
      segmented
      variant="outline"
      value={value}
      onValueChange={(next: string) => {
        if (next) onChange(next)
      }}
      aria-labelledby={labelledBy}
      aria-required={required}
      disabled={disabled}
      className="bg-muted gap-0.5 border-transparent p-[3px] shadow-none"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-[34px] border-0 px-4 shadow-none data-[state=off]:font-normal data-[state=on]:shadow-none"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
