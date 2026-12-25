import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { SHARE_PAGES, SHARE_TOPICS, shareCardPath, topicShareCardPath } from '../../../lib/share-card-path';
import { SHARE_CARD, shareCard, topicShareCard } from '../../../lib/share-cards';
import { LOCALES } from '../../../i18n/paths';
import { MAP_CARD_CSS } from '../../../lib/region-map';
import { SECTION_CARD_CSS } from '../../../lib/section-drawing';
import { withTokens } from '../../../lib/token-values';
import cardCss from '../../../styles/share-card.css?raw';

export const prerender = true;

const named = (path: string) => path.replace(/^.*\/|\.png$/g, '');

export function getStaticPaths() {
  return LOCALES.flatMap((locale) => [
    ...SHARE_PAGES.map((page) => ({ params: { card: named(shareCardPath(page, locale)) }, props: { draw: () => shareCard(page, locale) } })),
    ...SHARE_TOPICS.map((topic) => ({ params: { card: named(topicShareCardPath(topic, locale)) }, props: { draw: () => topicShareCard(topic, locale) } })),
  ]);
}

export const GET: APIRoute<{ draw: () => string }> = async ({ props }) => {
  const { width, height } = SHARE_CARD;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${withTokens(cardCss + MAP_CARD_CSS + SECTION_CARD_CSS)}</style>${props.draw()}</svg>`;
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
