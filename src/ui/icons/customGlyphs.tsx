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

export function BallpointPenGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M17.5 4.5a2.12 2.12 0 0 1 3 3L9.5 18.5a2 2 0 0 1-.83.5l-4.55 2.5a.5.5 0 0 1-.62-.62L6 16.33a2 2 0 0 1 .5-.83Z" />
      <path d="m16.5 5.5-2-2a1.41 1.41 0 0 0-2 0l-2 2" />
    </svg>
  );
}

export function FountainPenGlyph({
  size = 20,
  strokeWidth = 1.75,
  ...rest
}: CustomGlyphProps): JSX.Element {
  return (
    <svg {...baseProps(size, strokeWidth, rest)}>
      <path d="M13 6 15 4a1.41 1.41 0 0 1 2 0l3 3a1.41 1.41 0 0 1 0 2l-2 2Z" />
      <path d="M13 6 7.2 7.6a3 3 0 0 0-1.78 1.94L3 21l11.46-2.42a3 3 0 0 0 1.94-1.78L18 11" />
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
      <path d="M13 6 7.5 8a3 3 0 0 0-1.7 1.8L3.2 17.1a1 1 0 0 0 .22 1.08l2.4 2.4a1 1 0 0 0 1.08.22l7.3-2.6a3 3 0 0 0 1.8-1.7L18 11" />
      <path d="M4.62 19.38 11 13" />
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
      <path d="M3 6h18l-3 6 3 6H3l3-6Z" />
      <path d="M14 6 10 18" />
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
      <rect x="4" y="3" width="6" height="5" rx="1" />
      <rect x="4" y="14" width="16" height="6" rx="1" />
      <path d="M14 5h2.5a2 2 0 0 1 2 2v3" />
      <path d="m16 7.5 2.5 2.5 2.5-2.5" />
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
      <path d="M8.5 18 4.5 14a1.41 1.41 0 0 1 0-2l8-8a1.41 1.41 0 0 1 2 0l6 6a1.41 1.41 0 0 1 0 2l-6 6Z" />
      <path d="m8 8.5 8 8" />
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
      <path d="M9 15.5 5.5 12a1.41 1.41 0 0 1 0-2l7-7a1.41 1.41 0 0 1 2 0L20 8.5a1.41 1.41 0 0 1 0 2l-5 5Z" />
      <path d="m8.5 7 7.5 7.5" />
      <path d="M3 19.5h5" />
      <path d="M16 19.5h5" />
    </svg>
  );
}
