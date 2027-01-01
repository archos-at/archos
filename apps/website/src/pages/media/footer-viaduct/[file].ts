import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { VIADUCT_WIDTHS, viaductFile } from '../../../lib/footer-viaduct';

export const prerender = true;

const MASTER = 'src/assets/media/footer-viaduct.webp';

export function getStaticPaths() {
  return VIADUCT_WIDTHS.map((width) => ({ params: { file: viaductFile(width) }, props: { width } }));
}

export const GET: APIRoute<{ width: number }> = async ({ props }) => {
  const webp = await sharp(MASTER).resize({ width: props.width }).webp({ quality: 70 }).toBuffer();
  return new Response(new Uint8Array(webp), { headers: { 'Content-Type': 'image/webp' } });
};
