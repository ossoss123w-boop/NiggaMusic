import { LyricsFontChoice } from '../types/music';

export interface LyricsFontOption {
  id: LyricsFontChoice;
  label: string;
  category: string;
  stack: string;
}

export const LYRICS_FONTS: readonly LyricsFontOption[] = [
  { id: 'sf-pro', label: 'SF Pro Text', category: 'Clean', stack: '"SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif' },
  { id: 'outfit', label: 'Outfit', category: 'Geometric', stack: '"Outfit", sans-serif' },
  { id: 'dm-sans', label: 'DM Sans', category: 'Modern', stack: '"DM Sans", sans-serif' },
  { id: 'figtree', label: 'Figtree', category: 'Modern', stack: '"Figtree", sans-serif' },
  { id: 'plus-jakarta', label: 'Plus Jakarta', category: 'Modern', stack: '"Plus Jakarta Sans", sans-serif' },
  { id: 'google-sans', label: 'Google Sans', category: 'Rounded', stack: '"Google Sans Flex", "Sans Flex", sans-serif' },
  { id: 'bricolage', label: 'Bricolage', category: 'Expressive', stack: '"Bricolage Grotesque", "Outfit", sans-serif' },
  { id: 'urbanist', label: 'Urbanist', category: 'Sleek', stack: '"Urbanist", "Outfit", sans-serif' },
  { id: 'chillax', label: 'Chillax', category: 'Display', stack: '"Chillax", "Plus Jakarta Sans", sans-serif' },
  { id: 'playfair', label: 'Playfair', category: 'Editorial', stack: '"Playfair Display", Georgia, serif' },
  { id: 'fraunces', label: 'Fraunces', category: 'Editorial', stack: '"Fraunces", Georgia, serif' },
  { id: 'bebas', label: 'Bebas Neue', category: 'Condensed', stack: '"Bebas Neue", "Oswald", sans-serif' },
  { id: 'oswald', label: 'Oswald', category: 'Condensed', stack: '"Oswald", "Outfit", sans-serif' },
  { id: 'caveat', label: 'Manuscrita', category: 'Handwritten', stack: '"Caveat", cursive, sans-serif' },
  { id: 'editorial-serif', label: 'Editorial Serif', category: 'Serif', stack: 'Georgia, "Iowan Old Style", "Times New Roman", serif' },
  { id: 'mono', label: 'Mono Técnica', category: 'Mono', stack: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace' },
];

export function resolveLyricsFontStack(id?: LyricsFontChoice): string {
  return LYRICS_FONTS.find((f) => f.id === id)?.stack ?? LYRICS_FONTS[0].stack;
}
