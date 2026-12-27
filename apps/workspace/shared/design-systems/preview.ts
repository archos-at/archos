/** The formats a design system's sample files come in: one format skill each, with its media type. */
export const DESIGN_SAMPLE_MEDIA_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
} as const

export type DesignPreviewFormat = keyof typeof DESIGN_SAMPLE_MEDIA_TYPES

export const DESIGN_PREVIEW_FORMATS = Object.keys(DESIGN_SAMPLE_MEDIA_TYPES) as [
  DesignPreviewFormat,
  ...DesignPreviewFormat[],
]
