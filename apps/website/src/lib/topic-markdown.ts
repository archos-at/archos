import copy from '../i18n/pages/knowledge';
import { topicPath, type Topic } from '../i18n/knowledge-paths';
import type { Locale } from '../i18n/paths';
import { guidelinesOf } from './guideline-editions';
import identity, { withName } from './identity';
import { sourceLine, type Block } from './knowledge';
import { markdownText } from './knowledge-links';
import { topicCopy, topicEntry } from './topics';
import type { StateSlug } from '../i18n/knowledge-paths';

const cell = (text: string): string => text.replace(/\|/g, '\\|');
const row = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`;
const table = (head: string[], rows: string[][]): string => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

function blockMarkdown(block: Block, text: (value: string) => string): string[] {
  const lines = [`## ${block.title}`];
  if ('intro' in block && block.intro) lines.push(text(block.intro));
  if (block.kind === 'text') lines.push(...block.paragraphs.map(text));
  if (block.kind === 'rows') lines.push(block.rows.map(({ key, value }) => `- **${text(key)}**: ${text(value)}`).join('\n'));
  if (block.kind === 'steps') lines.push(block.steps.map((step, i) => `${i + 1}. **${step.title}**: ${text(step.text)}`).join('\n'));
  if (block.kind === 'table') {
    lines.push(table(block.head, block.rows.map((cells) => cells.map(text))));
    if (block.note) lines.push(text(block.note));
  }
  if (block.kind === 'passage') lines.push(`> ${block.quote}`);
  if (block.cite?.length) lines.push(block.cite.map((index) => `[${index + 1}]`).join(' '));
  return lines;
}

function guidelineLines(topic: Topic, locale: Locale): string[] {
  if (!topic.startsWith('state/')) return [];
  const c = copy[locale];
  const { guidelines1to5, guideline6, ordinance } = guidelinesOf(topic.slice('state/'.length) as StateSlug);
  return [
    `- ${c.guidelines1to5}: ${guidelines1to5.edition} (${guidelines1to5.since})\n- ${c.guideline6}: ${guideline6.edition} (${guideline6.since})\n- ${c.boundBy}: [${ordinance.title}](${ordinance.url})`,
  ];
}

export function topicMarkdown(topic: Topic, locale: Locale, site: URL): string {
  const page = topicCopy(topic, locale);
  const { checked, sources } = topicEntry(topic);
  const c = withName(copy[locale]);
  const text = (value: string) => markdownText(value, locale, site);
  return [
    `# ${page.heading}`,
    page.answer,
    `${c.checked.replace('{date}', checked)} ${new URL(topicPath(topic, locale), site).href}`,
    ...guidelineLines(topic, locale),
    ...page.blocks.flatMap((block) => blockMarkdown(block, text)),
    `## ${c.faq}`,
    ...page.faq.map(({ q, a }) => `**${q}**\n${a}`),
    `## ${c.sources}`,
    sources.map((source, i) => `${i + 1}. [${sourceLine(source)}](${source.url})`).join('\n'),
    c.disclaimer,
  ].join('\n\n') + '\n';
}

export function topicMarkdownResponse(topic: Topic, locale: Locale, site: URL | undefined): Response {
  return new Response(topicMarkdown(topic, locale, site ?? new URL(`https://${identity.domain}`)), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}
