'use client'

import type { ComponentProps, JSX } from 'react'
import Link from 'next/link'
import {
  buildModelHref,
  type BimModelHeaderView,
  type BimModelView,
} from '@/features/bim/model-handoff'
import { openModel } from '@/features/documents/open-model'

type ModelOpenLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'onClick'> & {
  model: BimModelHeaderView
  projectId: string
  view: BimModelView
}

export function ModelOpenLink({
  model,
  projectId,
  view,
  ...rest
}: ModelOpenLinkProps): JSX.Element {
  return (
    <Link
      {...rest}
      href={buildModelHref(projectId, { ...view, model: model.filename })}
      data-attr="model-card-open"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
          return
        event.preventDefault()
        openModel(model, view, projectId)
      }}
    />
  )
}
