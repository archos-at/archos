import { bare } from './color.mjs'

const ACCENTS = 6

const escape = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

const slot = (name, hex) => `<a:${name}><a:srgbClr val="${bare(hex)}"/></a:${name}>`

function colorScheme(look) {
  const { color } = look
  const accents = [color.accent, ...color.series.slice(0, ACCENTS - 1)]
  while (accents.length < ACCENTS) accents.push(color.muted)
  return [
    `<a:clrScheme name="${escape(look.name)}">`,
    slot('dk1', color.ink),
    slot('lt1', color.paper),
    slot('dk2', color.text),
    slot('lt2', color.band),
    ...accents.map((hex, index) => slot(`accent${index + 1}`, hex)),
    slot('hlink', color.ink),
    slot('folHlink', color.muted),
    '</a:clrScheme>',
  ].join('')
}

const panose = (face) => (/^0+$/.test(face.panose) ? '' : ` panose="${face.panose}"`)
const latin = (face) => `<a:latin typeface="${escape(face.office)}"${panose(face)}/><a:ea typeface=""/><a:cs typeface=""/>`

const fontScheme = (look) =>
  `<a:fontScheme name="${escape(look.name)}"><a:majorFont>${latin(look.face.heading)}</a:majorFont><a:minorFont>${latin(look.face.body)}</a:minorFont></a:fontScheme>`

const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
const stroke = (width) => `<a:ln w="${width}" cap="flat" cmpd="sng" algn="ctr">${solid}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`
const three = (part) => part.repeat(3)

const formatScheme = (look) =>
  [
    `<a:fmtScheme name="${escape(look.name)}">`,
    `<a:fillStyleLst>${three(solid)}</a:fillStyleLst>`,
    `<a:lnStyleLst>${[6350, 12700, 19050].map(stroke).join('')}</a:lnStyleLst>`,
    `<a:effectStyleLst>${three('<a:effectStyle><a:effectLst/></a:effectStyle>')}</a:effectStyleLst>`,
    `<a:bgFillStyleLst>${three(solid)}</a:bgFillStyleLst>`,
    '</a:fmtScheme>',
  ].join('')

export function officeTheme(look) {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${escape(look.name)}">`,
    `<a:themeElements>${colorScheme(look)}${fontScheme(look)}${formatScheme(look)}</a:themeElements>`,
    '<a:objectDefaults/><a:extraClrSchemeLst/>',
    '</a:theme>',
    '',
  ].join('\n')
}
