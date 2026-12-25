import type { JSX } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

export function PreferenceSwitchCard({
  icon: Icon,
  id,
  title,
  description,
  label,
  hint,
  checked,
  onChange,
  error,
}: {
  icon: LucideIcon
  id: string
  title: string
  description: string
  label: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
  error?: string | null
}): JSX.Element {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="text-muted-foreground size-4" aria-hidden />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Field orientation="horizontal">
          <div className="flex min-w-0 flex-col gap-1">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <FieldDescription>{hint}</FieldDescription>
            <Arrival>
              {error ? (
                <p role="alert" className="text-destructive text-xs">
                  {error}
                </p>
              ) : null}
            </Arrival>
          </div>
          <Switch id={id} checked={checked} onCheckedChange={onChange} aria-label={label} />
        </Field>
      </CardContent>
    </Card>
  )
}
