/*
 * GENERATED FILE — DO NOT EDIT BY HAND.
 * Source of truth: docs/design/tokens.json
 * Regenerate with: npm run tokens
 */

export const BRAND_META = {
  version: '1.0.0',
  date: '2026-12-06',
  brandName: 'NotEnoughNotes',
  brandSubtitle: 'Made by Kav1n',
} as const;

export const THEME_COLORS = {
  light: {
    bg: {
      app: '#F8F7FC',
      surface: '#FFFFFF',
      surfaceSubtle: '#F0EEF7',
      surfaceElevated: '#FCFBFE',
      hover: '#F5F2FD',
      pressed: '#EBE4FA',
      selected: '#EBE4FA',
      scrim: 'rgba(25, 24, 32, 0.32)',
    },
    text: {
      primary: '#191820',
      secondary: '#565169',
      tertiary: '#6D6882',
      accent: '#7151B8',
      accentStrong: '#5E40A3',
      accentLarge: '#9373D1',
      onAccent: '#FFFFFF',
      disabled: '#8C85A3',
    },
    icon: {
      primary: '#2D2A3A',
      secondary: '#565169',
      accent: '#9373D1',
      accentActive: '#7151B8',
      onAccent: '#FFFFFF',
      disabled: '#B8B2CA',
    },
    accent: {
      brand: '#9373D1',
      wash: '#BCA5F2',
      solid: '#7151B8',
      solidHover: '#5E40A3',
      subtle: '#EBE4FA',
    },
    border: {
      subtle: '#D6D2E3',
      control: '#8C85A3',
      accent: '#9373D1',
      glass: 'rgba(147, 115, 209, 0.22)',
    },
    focus: {
      ring: '#7151B8',
      halo: 'rgba(113, 81, 184, 0.20)',
    },
    status: {
      success: '#15734E',
      successBg: '#E6F6EF',
      warning: '#844D00',
      warningBg: '#FDF2E0',
      danger: '#B5263B',
      dangerBg: '#FCEAEF',
      info: '#2558A8',
      infoBg: '#E9F0FC',
      recording: '#CC233B',
    },
  },
  dark: {
    bg: {
      app: '#191820',
      surface: '#222129',
      surfaceSubtle: '#1D1C24',
      surfaceElevated: '#2B2936',
      hover: '#332E45',
      pressed: '#2E234A',
      selected: '#2E234A',
      scrim: 'rgba(8, 7, 13, 0.65)',
    },
    text: {
      primary: '#F5F3FA',
      secondary: '#BEB8CF',
      tertiary: '#9A93B0',
      accent: '#BCA5F2',
      accentStrong: '#D4C4FA',
      accentLarge: '#BCA5F2',
      onAccent: '#191820',
      disabled: '#6B657D',
    },
    icon: {
      primary: '#EAE6F5',
      secondary: '#BEB8CF',
      accent: '#BCA5F2',
      accentActive: '#D4C4FA',
      onAccent: '#191820',
      disabled: '#585369',
    },
    accent: {
      brand: '#9373D1',
      wash: '#2E234A',
      solid: '#BCA5F2',
      solidHover: '#CEBCFA',
      subtle: '#2E234A',
    },
    border: {
      subtle: '#322F3F',
      control: '#7A748F',
      accent: '#BCA5F2',
      glass: 'rgba(188, 165, 242, 0.18)',
    },
    focus: {
      ring: '#BCA5F2',
      halo: 'rgba(188, 165, 242, 0.25)',
    },
    status: {
      success: '#54D6A0',
      successBg: '#173329',
      warning: '#F5BD58',
      warningBg: '#362814',
      danger: '#F77A8D',
      dangerBg: '#3A1C23',
      info: '#82B4FA',
      infoBg: '#1B2A42',
      recording: '#FF6B7F',
    },
  },
} as const;

export const PAPER_TOKENS = {
  white: {
    label: 'Crisp White',
    mode: 'light',
    surface: '#FFFFFF',
    ruleLine: '#E4E1EE',
    marginLine: '#E8B8C8',
    gridMinor: '#EAE7F2',
    gridMajor: '#D8D3E8',
    dotGrid: '#C7C0DA',
    badgeBg: '#F0EEF7',
    badgeText: '#3D4DB7',
  },
  ivory: {
    label: 'Warm Ivory',
    mode: 'light',
    surface: '#FAF6EE',
    ruleLine: '#E6DFCE',
    marginLine: '#DFB4B0',
    gridMinor: '#EAE4D5',
    gridMajor: '#DAD1BC',
    dotGrid: '#C5BBA3',
  },
  lavenderMist: {
    label: 'Lavender Mist',
    mode: 'light',
    surface: '#F5F2FC',
    ruleLine: '#DFD7F2',
    marginLine: '#CAAEE8',
    gridMinor: '#E4DDF5',
    gridMajor: '#CFC1EC',
    dotGrid: '#B6A5DE',
  },
  dark: {
    label: 'Night Slate',
    mode: 'dark',
    surface: '#222129',
    ruleLine: '#33303E',
    marginLine: '#5C4058',
    gridMinor: '#2E2C39',
    gridMajor: '#3D3A4C',
    dotGrid: '#4E4A61',
    badgeBg: '#2B2936',
    badgeText: '#94A6FA',
  },
  oled: {
    label: 'True Black (OLED)',
    mode: 'dark',
    surface: '#000000',
    ruleLine: '#23212C',
    marginLine: '#52374E',
    gridMinor: '#1D1B25',
    gridMajor: '#2F2C3C',
    dotGrid: '#413D52',
  },
} as const;

export const INK_TOKENS = {
  pen: {
    obsidian: {
      label: 'Obsidian',
      light: '#191820',
      dark: '#F4F2FA',
    },
    graphite: {
      label: 'Graphite',
      light: '#544F66',
      dark: '#B8B2CC',
    },
    lavender: {
      label: 'Lavender',
      light: '#7151B8',
      dark: '#BCA5F2',
    },
    indigo: {
      label: 'Royal Indigo',
      light: '#3D4DB7',
      dark: '#94A6FA',
    },
    cobalt: {
      label: 'Cobalt Blue',
      light: '#1D5EC4',
      dark: '#7BB4FF',
    },
    teal: {
      label: 'Deep Teal',
      light: '#0E7278',
      dark: '#5AD4DC',
    },
    forest: {
      label: 'Forest Green',
      light: '#1B7547',
      dark: '#64D99B',
    },
    ochre: {
      label: 'Warm Ochre',
      light: '#8D5900',
      dark: '#F5BE58',
    },
    sienna: {
      label: 'Burnt Sienna',
      light: '#B54516',
      dark: '#FA9368',
    },
    crimson: {
      label: 'Crimson',
      light: '#BD2B45',
      dark: '#FA7A90',
    },
    plum: {
      label: 'Berry Plum',
      light: '#962B78',
      dark: '#EC8DCF',
    },
    espresso: {
      label: 'Espresso',
      light: '#6A4632',
      dark: '#D5A88F',
    },
  },
  okabeIto: {
    black: {
      label: 'OI Black',
      canonical: '#000000',
      light: '#14131A',
      dark: '#F4F2FA',
    },
    orange: {
      label: 'OI Orange',
      canonical: '#E69F00',
      light: '#9A5B00',
      dark: '#F2AE30',
    },
    skyBlue: {
      label: 'OI Sky Blue',
      canonical: '#56B4E9',
      light: '#1B6B9B',
      dark: '#6EC4F5',
    },
    bluishGreen: {
      label: 'OI Bluish Green',
      canonical: '#009E73',
      light: '#007857',
      dark: '#38CCA0',
    },
    yellow: {
      label: 'OI Ochre Yellow',
      canonical: '#F0E442',
      light: '#7D6F00',
      dark: '#F0E442',
    },
    blue: {
      label: 'OI Deep Blue',
      canonical: '#0072B2',
      light: '#00649E',
      dark: '#62B3EB',
    },
    vermilion: {
      label: 'OI Vermilion',
      canonical: '#D55E00',
      light: '#B84900',
      dark: '#F58642',
    },
    reddishPurple: {
      label: 'OI Reddish Purple',
      canonical: '#CC79A7',
      light: '#994C78',
      dark: '#E395C2',
    },
  },
  highlighter: {
    yellow: {
      label: 'Sunbeam Yellow',
      light: '#FCE87A',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#C9A522',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
    lavender: {
      label: 'Lavender Glow',
      light: '#CBB6F7',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#8E6FD4',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
    mint: {
      label: 'Mint Leaf',
      light: '#9BEAC8',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#33A678',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
    sky: {
      label: 'Sky Mist',
      light: '#9ED5FA',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#398FD1',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
    peach: {
      label: 'Peach Coral',
      light: '#FBC199',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#CC7241',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
    rose: {
      label: 'Rose Quartz',
      light: '#F8B3CC',
      lightAlpha: 0.48,
      lightBlend: 'multiply',
      dark: '#C45881',
      darkAlpha: 0.42,
      darkBlend: 'screen',
    },
  },
  adaptiveRule: {
    colorSpace: 'oklch',
    neutralChromaCutoff: 0.035,
    whiteoutLightnessMin: 0.96,
    neutralOutMinL: 0.67,
    neutralOutMaxL: 0.96,
    chromaticOutMinL: 0.74,
    chromaticOutMaxL: 0.9,
    chromaticChromaScale: 0.9,
    minDarkContrast: 4.8,
  },
} as const;

export const MOTION_TOKENS = {
  spring: {
    micro: {
      perceptualDurationMs: 140,
      cssDurationMs: 175,
      bounce: 0,
      dampingRatio: 1,
      cssEasing:
        'linear(0, 0.0874, 0.2575, 0.433, 0.584, 0.7032, 0.7925, 0.8572, 0.9029, 0.9347, 0.9564, 0.9711, 0.9809, 0.9875, 0.9918, 0.9947, 1)',
    },
    snappy: {
      perceptualDurationMs: 240,
      cssDurationMs: 348,
      bounce: 0.22,
      dampingRatio: 0.78,
      cssEasing:
        'linear(0, 0.12, 0.3535, 0.5848, 0.7668, 0.8904, 0.9642, 1.0021, 1.0172, 1.0198, 1.0168, 1.012, 1.0075, 1.0041, 1.0018, 1.0005, 1)',
    },
    smooth: {
      perceptualDurationMs: 340,
      cssDurationMs: 425,
      bounce: 0,
      dampingRatio: 1,
      cssEasing:
        'linear(0, 0.0874, 0.2575, 0.433, 0.584, 0.7032, 0.7925, 0.8572, 0.9029, 0.9347, 0.9564, 0.9711, 0.9809, 0.9875, 0.9918, 0.9947, 1)',
    },
  },
  reducedMotion: {
    durationMs: 150,
    easing: 'ease-out',
  },
  interaction: {
    pressScale: 0.95,
    hoverScale: 1.02,
  },
} as const;

export const SIZE_PX = {
  touchMin: 44,
  iconSm: 16,
  iconMd: 20,
  iconLg: 24,
  toolbarHeight: 52,
  toolbarHeightCompact: 48,
  focusPuck: 44,
  swatchVisual: 26,
  sidebarRegular: 268,
  sidebarWide: 288,
  windowControlClearanceWidth: 72,
  windowControlClearanceHeight: 44,
  bottomSafeMin: 24,
  edgeBand: 20,
} as const;

export const SPACE_PX = {
  '0': 0,
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '5': 20,
  '6': 24,
  '8': 32,
  '10': 40,
  '12': 48,
  '16': 64,
  '0.5': 2,
  '1.5': 6,
} as const;

export const BREAKPOINT_PX = {
  compact: 320,
  medium: 507,
  regular: 744,
  expanded: 1024,
  wide: 1366,
} as const;

export type ThemeMode = keyof typeof THEME_COLORS;
export type PaperId = keyof typeof PAPER_TOKENS;
export type CuratedPenId = keyof typeof INK_TOKENS.pen;
export type HighlighterId = keyof typeof INK_TOKENS.highlighter;
