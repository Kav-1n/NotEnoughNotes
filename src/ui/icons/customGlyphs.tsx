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
      <path d="M12.5 5.5 18.5 11.5" />
      <path d="M14.5 3.5a1.5 1.5 0 0 1 2.12 0l3.88 3.88a1.5 1.5 0 0 1 0 2.12l-2 2-6-6 2-2Z" />
      <path d="M12.5 5.5 6.8 8.3a2 2 0 0 0-1.02 1.24L3.5 20.5l10.96-2.28a2 2 0 0 0 1.24-1.02l2.8-5.7" />
      <path d="M3.5 20.5 10.6 13.4" />
      <circle cx="11.75" cy="12.25" r="1.25" />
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
      <path d="M14.5 3.5 20.5 9.5 11.5 18.5 5.5 12.5 14.5 3.5Z" />
      <path d="M5.5 12.5 3.25 18.75 7.25 20.75 11.5 18.5" />
      <path d="M11.5 6.5 17.5 12.5" />
      <path d="M5.25 19.75 9.5 15.5" />
      <path d="M16 20.5h4.5" />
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
      <path d="M3 8.5 4.2 7.5 3 6.5h18l-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1H3l1.2-1-1.2-1 1.2-1-1.2-1 1.2-1-1.2-1 1.2-1-1.2-1Z" />
      <path d="M8.5 7 6.5 17" />
      <path d="M13 7l-2 10" />
      <path d="M17.5 7l-2 10" />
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
      <rect x="3" y="3.5" width="8" height="5.5" rx="1.5" />
      <rect x="3" y="12.5" width="18" height="8" rx="2" />
      <path d="M6.5 17.5h11" />
      <path d="M8 16.5c1-1.6 2-1.6 3 0s2 1.6 3 0" />
      <path d="M14 6.25h4.5a1.5 1.5 0 0 1 1.5 1.5V9.5" />
      <path d="m18 7.75 2 1.75 2-1.75" />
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
      <path d="M13.5 3.8a1.7 1.7 0 0 1 2.4 0l1.3 1.3a1.7 1.7 0 0 1 0 2.4L7.7 17 3.5 18.2 4.7 14l8.8-10.2Z" />
      <path d="M11.8 5.8 15.2 9.2" />
      <circle cx="17.5" cy="17.5" r="3.5" />
      <path d="m15 15 5 5" />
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
      <path d="M11.5 15.5 6.8 10.8a1.8 1.8 0 0 1 0-2.55l4.45-4.45a1.8 1.8 0 0 1 2.55 0l4.7 4.7a1.8 1.8 0 0 1 0 2.55L14 15.5h-2.5Z" />
      <path d="M9.5 8.5 14.5 13.5" />
      <path d="M3 19.5c3-2.5 6-2.5 9 0s6 2.5 9 0" strokeDasharray="2.2 2.4" />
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
      <path d="M11.5 15.5 6.8 10.8a1.8 1.8 0 0 1 0-2.55l4.45-4.45a1.8 1.8 0 0 1 2.55 0l4.7 4.7a1.8 1.8 0 0 1 0 2.55L14 15.5h-2.5Z" />
      <path d="M9.5 8.5 14.5 13.5" />
      <path d="M3 19.5h5" />
      <path d="M16 19.5h5" />
      <path d="M11 19.5h2" strokeDasharray="1.5 2" />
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
      <path d="M3.5 8V5.5a2 2 0 0 1 2-2H8" />
      <path d="M16 3.5h2.5a2 2 0 0 1 2 2V8" />
      <path d="M20.5 16v2.5a2 2 0 0 1-2 2H16" />
      <path d="M8 20.5H5.5a2 2 0 0 1-2-2V16" />
      <rect x="7.5" y="7" width="9" height="10" rx="1.75" />
      <path d="M10 10.5h4" />
      <path d="M10 13.5h2.5" />
    </svg>
  );
}
