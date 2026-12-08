// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('Ruling 13: AboutSection licences load error and Retry', () => {
  afterEach(() => {
    cleanup();
    vi.doUnmock('../licenses.json');
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('shows an error message and Retry button when licences.json fails to load, then loads on Retry', async () => {
    let shouldFail = true;
    vi.doMock('../licenses.json', () => {
      if (shouldFail) {
        throw new Error('chunk offline');
      }
      return {
        default: {
          generatedFrom: 'package-lock.json',
          packages: [{ name: 'react', version: '19.0.0', license: 'MIT', textKey: 'MIT' }],
          texts: { MIT: 'MIT License' },
        },
      };
    });

    const { default: AboutSection } = await import('./About');
    render(<AboutSection />);

    fireEvent.click(screen.getByTestId('settings-licenses-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('settings-licenses-error')).toBeTruthy();
    });

    shouldFail = false;
    vi.resetModules();
    vi.doMock('../licenses.json', () => ({
      default: {
        generatedFrom: 'package-lock.json',
        packages: [{ name: 'react', version: '19.0.0', license: 'MIT', textKey: 'MIT' }],
        texts: { MIT: 'MIT License' },
      },
    }));

    fireEvent.click(screen.getByTestId('settings-licenses-retry'));
    await waitFor(() => {
      expect(screen.getByTestId('settings-licenses-list')).toBeTruthy();
    });
    expect(screen.getByText('react')).toBeTruthy();
  });
});
