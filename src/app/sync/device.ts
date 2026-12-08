/**
 * The engine's `device` record (B11w Deliverable 4; ADR-0004 §15 device file): a pure user-agent family parser with
 * no dependency, and the app version. The device file is informational (Settings, "your other iPad uses a newer
 * version", the `blob.notUploadedYet` placeholder), so a family name is enough: no model, version or build is read.
 * Names are proper nouns shown on other devices, so they are not translated.
 */

declare const __NEN_APP_VERSION__: string;

export interface UserAgentFacts {
  readonly userAgent: string;
  /** `navigator.maxTouchPoints`: iPadOS Safari sends a Mac user agent, but with more than one touch point. */
  readonly maxTouchPoints: number;
}

export interface DeviceFamily {
  readonly name: string;
  readonly platform: string;
}

const IPAD: DeviceFamily = { name: 'iPad', platform: 'ipados' };

const FAMILIES: readonly (readonly [RegExp, DeviceFamily])[] = [
  [/\biPad\b/, IPAD],
  [/\b(?:iPhone|iPod)\b/, { name: 'iPhone', platform: 'ios' }],
  [/\bAndroid\b/, { name: 'Android device', platform: 'android' }],
  [/\bCrOS\b/, { name: 'Chromebook', platform: 'chromeos' }],
  [/\b(?:Macintosh|Mac OS X)\b/, { name: 'Mac', platform: 'macos' }],
  [/\bWindows\b/, { name: 'Windows PC', platform: 'windows' }],
  [/\b(?:Linux|X11)\b/, { name: 'Linux PC', platform: 'linux' }],
];

/** The final fallback when no family matches. */
export const UNKNOWN_DEVICE: DeviceFamily = { name: 'Web browser', platform: 'unknown' };

export function parseDeviceFamily(facts: UserAgentFacts): DeviceFamily {
  const ua = facts.userAgent;
  if (/\bMacintosh\b/.test(ua) && facts.maxTouchPoints > 1) {
    return IPAD;
  }
  for (const [pattern, family] of FAMILIES) {
    if (pattern.test(ua)) {
      return family;
    }
  }
  return UNKNOWN_DEVICE;
}

export const FALLBACK_APP_VERSION = '0.1.0';

/** `__NEN_APP_VERSION__` (defined by `vite.config.ts` from package.json), with the same guard as `src/main.tsx`. */
export function readAppVersion(): string {
  return typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : FALLBACK_APP_VERSION;
}
