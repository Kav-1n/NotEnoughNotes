import type { JSX, SVGProps } from 'react';

export interface CustomGlyphProps extends SVGProps<SVGSVGElement> {
  readonly size?: number;
  readonly strokeWidth?: number;
}

function baseProps(
  size: number,
  strokeWidth: number,
  rest: SVGProps<SVGSVGElement>,
): SVGProps<SVGSVGElement> {
  return {
    xmlns: 'http://www.w3.org/2000/svg',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    focusable: 'false',
    ...rest,
  };
}

export function FountainPenGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M13 6 15 4a1.41 1.41 0 0 1 2 0l3 3a1.41 1.41 0 0 1 0 2l-2 2Z" />
      <path d="M13 6 7.8 8.2a3 3 0 0 0-1.66 1.88L3 21l10.92-3.14a3 3 0 0 0 1.88-1.66L18 11" />
      <path d="M3 21 9.59 14.41" />
      <circle cx="11" cy="13" r="2" />
    </svg>
  );
}

export function CalligraphyNibGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M13 6 15 4a1.41 1.41 0 0 1 2 0l3 3a1.41 1.41 0 0 1 0 2l-2 2Z" />
      <path d="M13 6 3 16l5 5 10-10" />
      <path d="m5.5 18.5 6-6" />
    </svg>
  );
}

export function StudyTapeGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M3 6h18l-2 3 2 3-2 3 2 3H3l2-3-2-3 2-3Z" />
      <path d="M11 6 7 18" />
      <path d="M17 6 13 18" />
    </svg>
  );
}

export function ZoomWindowGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <rect x="3" y="3" width="8" height="6" rx="1" />
      <rect x="3" y="13" width="18" height="8" rx="2" />
      <path d="M7 17h10" />
      <path d="M14 5h3a2 2 0 0 1 2 2v3" />
      <path d="m17 8 2 2 2-2" />
    </svg>
  );
}

export function PencilOnlyGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M10.5 3.5a2.12 2.12 0 0 1 3 3L6.5 13.5 3 14.5 4 11Z" />
      <path d="M15 21v-7.5a2 2 0 0 1 4 0V21" />
      <path d="m12.5 13 8.5 7.5" />
    </svg>
  );
}

export function StrokeEraserGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M9.5 14 7 11.5a1.41 1.41 0 0 1 0-2L12.5 4a1.41 1.41 0 0 1 2 0L19 8.5a1.41 1.41 0 0 1 0 2L15.5 14Z" />
      <path d="m9.5 7 6.5 6.5" />
      <path d="m3 3 3 3" />
      <path d="M6 3 3 6" />
      <path d="M3 19.5c3-2 6-2 9 0s6 2 9 0" />
    </svg>
  );
}

export function PartialEraserGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M8.5 15 6 12.5a1.41 1.41 0 0 1 0-2L11.5 5a1.41 1.41 0 0 1 2 0L18 9.5a1.41 1.41 0 0 1 0 2L14.5 15Z" />
      <path d="m8.5 8 6.5 6.5" />
      <path d="M3 19h5" />
      <path d="M16 19h5" />
    </svg>
  );
}

export function FocusModeGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <rect x="8" y="7" width="8" height="10" rx="2" />
    </svg>
  );
}
