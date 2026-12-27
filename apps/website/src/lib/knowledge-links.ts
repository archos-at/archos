import { topicPath, type Topic } from '../i18n/knowledge-paths';
import { ROUTES, localePath, type Locale, type RouteKey } from '../i18n/paths';
import { textParts, type LinkTarget } from './knowledge';

export function targetPath(target: LinkTarget, locale: Locale): string {
  const key = target.replace(/^page\//, '');
  return key in ROUTES ? localePath(key as RouteKey, locale) : topicPath(target as Topic, locale);
}

export function markdownText(text: string, locale: Locale, base: URL): string {
  return textParts(text)
    .map((part) => (typeof part === 'string' ? part : `[${part.text}](${new URL(targetPath(part.target, locale), base).href})`))
    .join('');
}
