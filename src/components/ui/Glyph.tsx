import { GLYPHS, type GlyphName } from '../../lib/glyphs';

interface GlyphProps {
  name: GlyphName;
  size?: number;
  className?: string;
}

/** Renders one of the website pictograms defined in `lib/glyphs`. */
export default function Glyph({ name, size = 20, className = '' }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {GLYPHS[name]}
    </svg>
  );
}
