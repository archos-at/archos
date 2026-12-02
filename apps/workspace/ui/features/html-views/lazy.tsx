'use client'

import dynamic from 'next/dynamic'

export const LazyHtmlView = dynamic(() => import('./html-view').then((module) => module.HtmlView), { ssr: false })

export const LazyHtmlViewDialog = dynamic(() => import('./html-view-dialog').then((module) => module.HtmlViewDialog), {
  ssr: false,
})
