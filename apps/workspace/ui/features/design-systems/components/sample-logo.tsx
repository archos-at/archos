import type { JSX } from 'react'
import { pt, type LogoBox, type LookDrawing } from '../lib/look-drawing'

const NAME_WIDTH = 260

/** The office's mark in its margin; the office's name where it has no logo yet. */
export function SampleLogo({ look, logo, box, side }: {
  look: LookDrawing
  logo: string | null
  box: LogoBox
  side: number
}): JSX.Element {
  const place = logo ? look.logo : { edge: 'top', side: 'left' }
  return (
    <div
      className="absolute flex items-center"
      data-testid="sample-logo"
      data-place={`${place.edge}-${place.side}`}
      style={{ [place.edge]: pt(box.inset), [place.side]: pt(side), height: pt(box.height) }}
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- the office's SVG from memory; next/image cannot load it
        <img src={logo} alt="" className="block h-full w-auto object-contain" style={{ maxWidth: pt(box.width), objectPosition: place.side }} />
      ) : (
        <span className="line-clamp-2 text-balance" style={{ ...look.face('heading'), ...look.print('subheading'), maxWidth: pt(NAME_WIDTH), color: look.color('ink') }}>
          {look.name}
        </span>
      )}
    </div>
  )
}

/** The foot of a page or slide: the number keeps clear of the logo, on the side every file puts it. */
export function SampleFoot({ look, logo, bottom, side, text, number, className }: {
  look: LookDrawing
  logo: string | null
  bottom: number
  side: number
  text: JSX.Element
  number: string
  className?: string
}): JSX.Element {
  const { edge, number: at } = look.logo
  const beside = logo !== null && edge === 'bottom'
  const numberFirst = logo !== null && at === 'left'
  return (
    <div
      className={className}
      data-testid="sample-foot"
      style={{
        position: 'absolute',
        insetInline: pt(side),
        bottom: pt(bottom),
        display: 'flex',
        gap: pt(16),
        justifyContent: beside ? (numberFirst ? 'flex-start' : 'flex-end') : 'space-between',
      }}
    >
      {numberFirst ? <span className="tabular-nums">{number}</span> : null}
      {text}
      {numberFirst ? null : <span className="tabular-nums">{number}</span>}
    </div>
  )
}
