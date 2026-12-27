import { HTML_VIEW_BOOTSTRAP_SCRIPTS, THEME_STYLE_ID } from './bootstrap'
import { HTML_VIEW_BASE_CSS, HTML_VIEW_FONT_CSS, HTML_VIEW_KIT_CSS } from './kit'
import { sanitizeThemeVariables, type HtmlViewTheme, type HtmlViewTrust } from './protocol'
import { HTML_VIEW_DEFAULT_THEMES } from './theme'

export const HTML_VIEW_SANDBOX: Readonly<Record<HtmlViewTrust, string>> = {
  agent: 'allow-scripts allow-forms',
  foreign: 'allow-scripts',
}

const NONCE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/

function fetchDirectives(trust: HtmlViewTrust, nonce: string | undefined): string[] {
  const agent = trust === 'agent'
  return [
    "default-src 'none'",
    agent ? "script-src 'unsafe-inline' blob: 'self'" : `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    agent ? "font-src data: blob: 'self'" : 'font-src data:',
    agent ? 'worker-src blob: data:' : "worker-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ]
}

export interface HtmlViewPolicy {
  trust: HtmlViewTrust
  nonce?: string
}

function requireNonce({ trust, nonce }: HtmlViewPolicy): string | undefined {
  if (trust === 'agent') return undefined
  if (!nonce || !NONCE.test(nonce))
    throw new Error('A foreign HTML view needs a nonce for its bootstrap')
  return nonce
}

export function htmlViewDocumentPolicy(policy: HtmlViewPolicy): string {
  return fetchDirectives(policy.trust, requireNonce(policy)).join('; ')
}

export function htmlViewResponsePolicy(policy: HtmlViewPolicy): string {
  return [
    `sandbox ${HTML_VIEW_SANDBOX[policy.trust]}`,
    ...fetchDirectives(policy.trust, requireNonce(policy)),
    "frame-ancestors 'self'",
  ].join('; ')
}

const TAG_ATTRIBUTES = String.raw`(?:[^"'<>]|"[^"]*"|'[^']*')*`
const BASE_TAG = new RegExp(String.raw`<base(?=[\s/>])${TAG_ATTRIBUTES}>`, 'gi')
const META_TAG = new RegExp(String.raw`<meta(?=[\s/>])${TAG_ATTRIBUTES}>`, 'gi')
const LINK_TAG = new RegExp(String.raw`<link(?=[\s/>])${TAG_ATTRIBUTES}>`, 'gi')
const NAMED_REFERENCES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  tab: '\t',
  newline: '\n',
  colon: ':',
}
const CHARACTER_REFERENCE = /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));?/gi

function decodeCharacterReferences(text: string): string {
  return text.replace(CHARACTER_REFERENCE, (match, decimal?: string, hex?: string, name?: string) => {
    if (name) return NAMED_REFERENCES[name.toLowerCase()] ?? match
    const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

const HTTP_EQUIV = /http-equiv\s*=\s*["']?\s*refresh\b/i
const RESOURCE_HINT = /\brel\s*=\s*["']?[^"'>]*\b(?:dns-prefetch|preconnect|prefetch|prerender)\b/i

export function stripDocumentOverrides(html: string): string {
  return html
    .replace(BASE_TAG, '')
    .replace(META_TAG, (tag) => (HTTP_EQUIV.test(decodeCharacterReferences(tag)) ? '' : tag))
    .replace(LINK_TAG, (tag) => (RESOURCE_HINT.test(decodeCharacterReferences(tag)) ? '' : tag))
}

function rootRule(theme: HtmlViewTheme): string {
  const declarations = Object.entries(sanitizeThemeVariables(theme.variables))
    .map(([name, value]) => `${name}:${value};`)
    .join('')
  return `:root{color-scheme:${theme.appearance === 'dark' ? 'dark' : 'light'};${declarations}}`
}

function themeCss(theme: HtmlViewTheme | undefined): string {
  if (theme) return rootRule(theme)
  const { light, dark } = HTML_VIEW_DEFAULT_THEMES
  return `${rootRule(light)}@media (prefers-color-scheme: dark){${rootRule(dark)}}`
}

const LEADING_DOCTYPE = /^\uFEFF?\s*<!doctype[^>]*>/i

export interface ComposeHtmlViewOptions extends HtmlViewPolicy {
  theme?: HtmlViewTheme
  embedPolicy?: boolean
}

export function composeHtmlView(html: string, options: ComposeHtmlViewOptions): string {
  const nonce = requireNonce(options)
  const attribute = nonce ? ` nonce="${nonce}"` : ''
  const body = stripDocumentOverrides(html)
  const doctype = LEADING_DOCTYPE.exec(body)?.[0] ?? ''
  const head = [
    '<meta charset="utf-8">',
    options.embedPolicy
      ? `<meta http-equiv="Content-Security-Policy" content="${htmlViewDocumentPolicy(options)}">`
      : '',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style id="${THEME_STYLE_ID}"${attribute}>${themeCss(options.theme)}</style>`,
    `<style${attribute}>${options.trust === 'agent' ? HTML_VIEW_FONT_CSS : ''}${HTML_VIEW_BASE_CSS}${HTML_VIEW_KIT_CSS}</style>`,
    `<script${attribute}>${HTML_VIEW_BOOTSTRAP_SCRIPTS[options.trust]}</script>`,
  ].join('')
  return `${doctype || '<!doctype html>'}${head}${body.slice(doctype.length)}`
}
