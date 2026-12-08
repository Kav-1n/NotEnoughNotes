import { afterEach, describe, expect, it, vi } from 'vitest';
import { FALLBACK_APP_VERSION, parseDeviceFamily, readAppVersion, UNKNOWN_DEVICE } from './device';

const UA = {
  iPadOld:
    'Mozilla/5.0 (iPad; CPU OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  iPadDesktop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  iPhone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  chromebook:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  linux:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseDeviceFamily', () => {
  it('names the device family from the user agent', () => {
    expect(parseDeviceFamily({ userAgent: UA.iPadOld, maxTouchPoints: 5 })).toEqual({
      name: 'iPad',
      platform: 'ipados',
    });
    expect(parseDeviceFamily({ userAgent: UA.iPhone, maxTouchPoints: 5 })).toEqual({
      name: 'iPhone',
      platform: 'ios',
    });
    expect(parseDeviceFamily({ userAgent: UA.android, maxTouchPoints: 5 }).platform).toBe(
      'android',
    );
    expect(parseDeviceFamily({ userAgent: UA.chromebook, maxTouchPoints: 0 }).platform).toBe(
      'chromeos',
    );
    expect(parseDeviceFamily({ userAgent: UA.windows, maxTouchPoints: 0 }).platform).toBe(
      'windows',
    );
    expect(parseDeviceFamily({ userAgent: UA.linux, maxTouchPoints: 0 }).platform).toBe('linux');
  });

  it('tells an iPad with a desktop user agent from a Mac by its touch points', () => {
    expect(parseDeviceFamily({ userAgent: UA.iPadDesktop, maxTouchPoints: 5 })).toEqual({
      name: 'iPad',
      platform: 'ipados',
    });
    expect(parseDeviceFamily({ userAgent: UA.iPadDesktop, maxTouchPoints: 0 })).toEqual({
      name: 'Mac',
      platform: 'macos',
    });
  });

  it('falls back to a generic name for an unknown or empty user agent', () => {
    expect(parseDeviceFamily({ userAgent: '', maxTouchPoints: 0 })).toBe(UNKNOWN_DEVICE);
    expect(parseDeviceFamily({ userAgent: 'curl/8.5.0', maxTouchPoints: 0 })).toBe(UNKNOWN_DEVICE);
  });
});

describe('readAppVersion', () => {
  it('reads the build-time version and falls back without one', () => {
    expect(readAppVersion()).toBe(FALLBACK_APP_VERSION);
    vi.stubGlobal('__NEN_APP_VERSION__', '9.8.7');
    expect(readAppVersion()).toBe('9.8.7');
  });
});
