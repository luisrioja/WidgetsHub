import type { ReactNode } from 'react';

/**
 * Pictograms a user can pick for a saved website instead of its favicon.
 *
 * Drawn in the same language as `Icon` — monoline, 1.5px stroke, no fill,
 * round caps, 20px grid — so a picked glyph sits beside favicons and UI icons
 * as part of the same instrument panel rather than as a colourful emoji.
 * Kept apart from `Icon` because these are content, not interface controls.
 */
export const GLYPHS = {
  home: <path d="M3.5 9 10 3.5 16.5 9M5.5 7.5V16h9V7.5M8.5 16v-4h3v4" />,
  mail: (
    <>
      <rect x="3" y="5" width="14" height="10" rx="1.5" />
      <path d="m3.5 6 6.5 5 6.5-5" />
    </>
  ),
  chat: <path d="M4 4.5h12v8H9l-3.5 3v-3H4Z" />,
  code: <path d="M7 6 3 10l4 4M13 6l4 4-4 4M11 4.5 9 15.5" />,
  terminal: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="m6 8.5 2.5 2L6 12.5M10 12.5h4" />
    </>
  ),
  music: (
    <>
      <path d="M7.5 14V5.5l8-2V12" />
      <circle cx="5.75" cy="14" r="1.75" />
      <circle cx="13.75" cy="12" r="1.75" />
    </>
  ),
  video: (
    <>
      <rect x="2.5" y="5" width="11" height="10" rx="1.5" />
      <path d="m13.5 8.5 4-2.5v8l-4-2.5" />
    </>
  ),
  camera: (
    <>
      <path d="M3 7h3l1.5-2h5L14 7h3v9H3Z" />
      <circle cx="10" cy="11.25" r="2.75" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <circle cx="7.5" cy="8" r="1.25" />
      <path d="m3.5 14 4.5-4 3 2.5 2-1.5 3.5 3" />
    </>
  ),
  cart: (
    <>
      <path d="M2.5 3.5h2l2 9h9l1.5-6.5H5.5" />
      <circle cx="8" cy="15.5" r="1" />
      <circle cx="14" cy="15.5" r="1" />
    </>
  ),
  bag: <path d="M4.5 7h11l-1 9.5h-9ZM7.5 7V5.5a2.5 2.5 0 0 1 5 0V7" />,
  news: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M6 7.5h8M6 10.5h8M6 13h5" />
    </>
  ),
  book: (
    <path d="M10 5.5C8.5 4.5 6 4 3.5 4.5v10c2.5-.5 5 0 6.5 1 1.5-1 4-1.5 6.5-1v-10c-2.5-.5-5 0-6.5 1ZM10 5.5v10" />
  ),
  calendar: (
    <>
      <rect x="3" y="4.5" width="14" height="12" rx="1.5" />
      <path d="M3 8.5h14M7 3v3M13 3v3" />
    </>
  ),
  pin: (
    <>
      <path d="M10 17s5.5-5 5.5-9a5.5 5.5 0 0 0-11 0c0 4 5.5 9 5.5 9Z" />
      <circle cx="10" cy="8" r="2" />
    </>
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M3 10h14M10 3c2 2 2.75 4.5 2.75 7S12 15 10 17c-2-2-2.75-4.5-2.75-7S8 5 10 3Z" />
    </>
  ),
  cloud: <path d="M6 15.5a3.5 3.5 0 0 1-.5-6.96A4.5 4.5 0 0 1 14.2 7.5 3.75 3.75 0 0 1 14 15.5Z" />,
  folder: <path d="M3 5.5h4.5l1.5 2h8V15H3Z" />,
  briefcase: (
    <>
      <rect x="3" y="6.5" width="14" height="9" rx="1.5" />
      <path d="M7.5 6.5v-2h5v2M3 10.5h14" />
    </>
  ),
  card: (
    <>
      <rect x="2.5" y="5" width="15" height="10" rx="1.5" />
      <path d="M2.5 8.5h15M5.5 12h3" />
    </>
  ),
  chart: <path d="M3.5 16.5h13M6 13.5v-3M10 13.5V6M14 13.5V9" />,
  game: (
    <>
      <path d="M6.5 6.5h7a4 4 0 0 1 3.9 4.9l-.6 2.6a1.8 1.8 0 0 1-3 .9L12 13.5H8l-1.8 1.4a1.8 1.8 0 0 1-3-.9l-.6-2.6a4 4 0 0 1 3.9-4.9ZM6.5 9v2.5M5.25 10.25h2.5" />
      <path d="M13 9.75v.01M14.5 11.25v.01" strokeWidth="2" />
    </>
  ),
  star: <path d="m10 3 2.1 4.5 4.9.6-3.6 3.4.9 4.9L10 14l-4.3 2.4.9-4.9L3 8.1l4.9-.6Z" />,
  heart: (
    <path d="M10 16s-6.5-3.8-6.5-8.3A3.5 3.5 0 0 1 10 5.5a3.5 3.5 0 0 1 6.5 2.2C16.5 12.2 10 16 10 16Z" />
  ),
  bolt: <path d="M11 2.5 4.5 11H10l-1 6.5L15.5 9H10Z" />,
  coffee: (
    <path d="M4 8h9.5v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4ZM13.5 9h1a2 2 0 0 1 0 4h-1M7 3.5v2M10 3.5v2" />
  ),
  bookmark: <path d="M5.5 3.5h9v13L10 13l-4.5 3.5Z" />,
  sparkle: <path d="M10 3c.6 3.6 3.4 6.4 7 7-3.6.6-6.4 3.4-7 7-.6-3.6-3.4-6.4-7-7 3.6-.6 6.4-3.4 7-7Z" />,
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof GLYPHS;

export const GLYPH_NAMES = Object.keys(GLYPHS) as GlyphName[];

/** Guards against stored state naming a glyph that no longer exists. */
export function isGlyphName(value: unknown): value is GlyphName {
  return typeof value === 'string' && Object.hasOwn(GLYPHS, value);
}
