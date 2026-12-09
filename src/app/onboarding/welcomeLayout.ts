import type { ItemFrame } from '@/model';

/**
 * Frozen page-space layout constants for the Welcome notebook (B13 §10.2, `10-onboarding.md`).
 * A4 portrait page size: 595 × 842 pt. Coordinates are deterministic page pt.
 */

export const WELCOME_SEED_ID = 'welcome-v1';

export const WELCOME_PAGE_SIZE = Object.freeze({ w: 595, h: 842 } as const);

export const WELCOME_PAGE_IDS = Object.freeze([
  'WelcomePage00001',
  'WelcomePage00002',
  'WelcomePage00003',
] as const);

export type WelcomeExerciseId = 'ex1' | 'ex2' | 'ex3' | 'ex4' | 'ex5';

export const WELCOME_EXERCISE_IDS: readonly WelcomeExerciseId[] = Object.freeze([
  'ex1',
  'ex2',
  'ex3',
  'ex4',
  'ex5',
]);

export interface ZoneRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const WELCOME_LAYOUT = Object.freeze({
  // Page 1: reserved top margin (0..270 pt) clears the closed overlay and compact toolbar at 320–1180 pt for both hands
  mastheadTitle: { x: 48, y: 270, w: 499, h: 34, rot: 0 } satisfies ItemFrame,
  mastheadByline: { x: 48, y: 304, w: 499, h: 24, rot: 0 } satisfies ItemFrame,
  mastheadSub: { x: 48, y: 328, w: 499, h: 28, rot: 0 } satisfies ItemFrame,
  ex1Prompt: { x: 48, y: 358, w: 499, h: 30, rot: 0 } satisfies ItemFrame,
  ex1Zone: { x: 48, y: 390, w: 499, h: 116 } satisfies ZoneRect,
  ex2Prompt: { x: 48, y: 524, w: 499, h: 48, rot: 0 } satisfies ItemFrame,
  ex2Zone: { x: 48, y: 576, w: 499, h: 132 } satisfies ZoneRect,

  // Page 2: Exercise 3 (Scribble to erase) + Exercise 4 (Draw & hold shape snap); ends at y=530 pt to clear compact bottom overlay
  ex3Prompt: { x: 48, y: 48, w: 499, h: 48, rot: 0 } satisfies ItemFrame,
  ex3Zone: { x: 48, y: 102, w: 499, h: 176 } satisfies ZoneRect,
  ex4Prompt: { x: 48, y: 292, w: 499, h: 48, rot: 0 } satisfies ItemFrame,
  ex4Zone: { x: 48, y: 346, w: 499, h: 184 } satisfies ZoneRect,

  // Page 3: Exercise 5 (Pinch to zoom) + miniature secret note
  ex5Prompt: { x: 48, y: 56, w: 499, h: 64, rot: 0 } satisfies ItemFrame,
  ex5Zone: { x: 48, y: 128, w: 499, h: 240 } satisfies ZoneRect,
  secretNote: { x: 196, y: 224, w: 204, h: 32, rot: 0 } satisfies ItemFrame,
} as const);

export const WELCOME_SEED_CREATED_AT = Object.freeze({
  ms: 1_796_688_000_000, // 2026-12-08T00:00:00Z — frozen deterministic seed timestamp
  counter: 0,
  node: 'seed000000000001',
} as const);
