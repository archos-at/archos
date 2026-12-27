import { ROUND_CORNER_MM } from './language.mjs'

const px = (pt) => Math.round((pt * 96) / 72)

export function vegaConfig(look) {
  const { color, face, print, language, tone } = look
  const label = { labelColor: color.muted, labelFont: face.body.pdf.stack, labelFontSize: px(print.small.size) }
  return {
    background: color.paper,
    font: face.body.pdf.stack,
    padding: 8,
    view: { stroke: null },
    mark: { color: color.series[0] },
    bar: { color: color.series[0], ...(language.corners === 'round' ? { cornerRadiusEnd: px(ROUND_CORNER_MM) } : { cornerRadius: 0 }) },
    line: { color: color.series[0], strokeWidth: 1.5 },
    point: { color: color.series[0], filled: true, size: 30 },
    range: { category: color.series, ordinal: color.series, ramp: [color.band, color.ink] },
    axis: {
      ...label,
      titleColor: color.muted,
      titleFont: face.body.pdf.stack,
      titleFontSize: px(print.small.size),
      titleFontWeight: face.body.pdf.weight,
      domainColor: color.lineStrong,
      tickColor: color.lineStrong,
      gridColor: color.line,
    },
    axisX: { grid: false },
    axisY: { domain: false, ticks: false, labelPadding: 6 },
    legend: { ...label, titleColor: color.muted, titleFont: face.body.pdf.stack, orient: 'bottom', symbolType: 'square' },
    title: { color: tone.title, font: face.heading.pdf.stack, fontSize: px(print.heading.size), fontWeight: language.titles === 'strong' ? face.heading.pdf.strong : face.heading.pdf.weight, anchor: language.align === 'center' ? 'middle' : 'start', offset: 12 },
    text: { color: color.text, font: face.body.pdf.stack, fontSize: px(print.body.size) },
  }
}
