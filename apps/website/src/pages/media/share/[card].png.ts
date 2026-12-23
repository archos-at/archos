import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { SHARE_PAGES, shareCardPath, type SharePage } from '../../../lib/share-card-path';
import { SHARE_CARD, shareCard } from '../../../lib/share-cards';
import type { Locale } from '../../../i18n/paths';
import { withTokens } from '../../../lib/token-values';
import cardCss from '../../../styles/share-card.css?raw';

export const prerender = true;

export function getStaticPaths() {
  const locales: Locale[] = ['de', 'en'];
  return SHARE_PAGES.flatMap((page) =>
    locales.map((locale) => ({ params: { card: shareCardPath(page, locale).replace(/^.*\/|\.png$/g, '') }, props: { page, locale } })),
  );
}

export const GET: APIRoute<{ page: SharePage; locale: Locale }> = async ({ props }) => {
  const { width, height } = SHARE_CARD;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${withTokens(cardCss)}</style>${shareCard(props.page, props.locale)}</svg>`;
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
