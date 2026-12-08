import { PAPER_TOKENS, type PaperId } from '@/design/tokens';

export const PAPER_IDS: readonly PaperId[] = [
  'white',
  'ivory',
  'lavenderMist',
  'dark',
  'oled',
] as const;

export const PAPER_LABEL_KEYS = {
  white: 'paper.white',
  ivory: 'paper.ivory',
  lavenderMist: 'paper.mist',
  dark: 'paper.slate',
  oled: 'paper.oled',
} as const satisfies Readonly<Record<PaperId, string>>;

export type PaperLabelKey = (typeof PAPER_LABEL_KEYS)[PaperId];

export function isPaperId(value: unknown): value is PaperId {
  return typeof value === 'string' && Object.hasOwn(PAPER_TOKENS, value);
}

export function resolvePaperId(raw: string | undefined | null): PaperId {
  return isPaperId(raw) ? raw : 'white';
}

export function paperLabelKey(paper: PaperId): PaperLabelKey {
  return PAPER_LABEL_KEYS[paper];
}

export function paperTone(paper: string | undefined | null): 'light' | 'dark' {
  return PAPER_TOKENS[resolvePaperId(paper)].mode;
}

export function paperTokensFor(paper: string | undefined | null): (typeof PAPER_TOKENS)[PaperId] {
  return PAPER_TOKENS[resolvePaperId(paper)];
}
