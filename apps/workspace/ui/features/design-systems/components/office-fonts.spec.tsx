import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { DesignJson, DesignSystemDetail } from '@/adapters/api/design-systems-client'
import { useOfficeFonts } from './office-fonts'

const DETAIL = { id: 'look-1' } as DesignSystemDetail
const DESIGN = {
  type: {
    heading: { family: 'Office Grotesk', files: { '400': 'fonts/office.ttf' } },
    body: { family: 'Office Grotesk', files: {} },
  },
} as unknown as DesignJson
const UPLOADS = new Map<string, File>()

const fontThatLoads = (load: () => Promise<unknown>) =>
  vi.stubGlobal(
    'FontFace',
    class {
      load = load
    }
  )

describe('useOfficeFonts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not call a font missing while its letters are still on the way', () => {
    fontThatLoads(() => new Promise(() => {}))
    const { result } = renderHook(() => useOfficeFonts(DETAIL, DESIGN, UPLOADS))

    expect(result.current).toEqual([])
  })

  it('names the font once its letters cannot be had', async () => {
    fontThatLoads(() => Promise.reject(new Error('refused')))
    const { result } = renderHook(() => useOfficeFonts(DETAIL, DESIGN, UPLOADS))

    await waitFor(() => expect(result.current).toEqual(['Office Grotesk']))
  })

  it('takes the name back as soon as another file is on the way for a refused font', async () => {
    fontThatLoads(() => Promise.reject(new Error('refused')))
    const { result, rerender } = renderHook((design: DesignJson) => useOfficeFonts(DETAIL, design, UPLOADS), {
      initialProps: DESIGN,
    })
    await waitFor(() => expect(result.current).toEqual(['Office Grotesk']))

    fontThatLoads(() => new Promise(() => {}))
    rerender({
      type: { ...DESIGN.type, heading: { family: 'Office Grotesk', files: { '400': 'fonts/office-2.ttf' } } },
    } as unknown as DesignJson)

    expect(result.current).toEqual([])
  })
})
