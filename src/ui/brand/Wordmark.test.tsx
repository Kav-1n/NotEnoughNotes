import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Wordmark } from './Wordmark';

afterEach(cleanup);

describe('src/ui/brand/Wordmark', () => {
  it('renders brand name and subtitle without heading by default', () => {
    render(<Wordmark />);
    expect(screen.getByText('NotEnoughNotes')).toBeTruthy();
    expect(screen.getByText('Made by Kav1n')).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('renders as h1 only when asHeading is set (Splash)', () => {
    render(<Wordmark variant="hero" asHeading />);
    expect(screen.getByRole('heading', { level: 1, name: 'NotEnoughNotes' })).toBeTruthy();
  });
});
