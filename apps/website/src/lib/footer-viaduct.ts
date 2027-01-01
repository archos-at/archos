import { footerViaduct } from './media';

export const VIADUCT_WIDTHS = [960, 1440, 1920, 2880, 3840];

const master = footerViaduct.src.replace(/^.*\/|\?.*$/g, '');

export const viaductFile = (width: number) => `${width}-${master}`;

export const viaductPath = (width: number) => `/media/footer-viaduct/${viaductFile(width)}`;
