import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { stackNavigator } from './navigator';
import { Link, usePathname } from './one-adapter';

/**
 * Mirrors CreateRootLayout.native: the consumer root layout renders around
 * the active child and reads usePathname() on that first paint — before the
 * navigation host has mounted (One: routeInfo is still undefined; seam: the
 * nav snapshot is not ready). Unguarded `.pathname` throws and the app never
 * boots.
 */
const RootLayoutReadingPathname = ({ children }: { children?: ReactNode }) => {
  const pathname = usePathname();
  return (
    <div>
      <span data-testid="pathname">{pathname}</span>
      {children}
    </div>
  );
};

describe('usePathname (native seam, first render)', () => {
  beforeEach(() => {
    stackNavigator.detach();
    vi.restoreAllMocks();
  });

  it('returns / when a root layout reads it before the nav snapshot exists', () => {
    vi.spyOn(stackNavigator, 'getSnapshot').mockReturnValue(undefined as never);

    render(
      <RootLayoutReadingPathname>
        <div data-testid="slot" />
      </RootLayoutReadingPathname>,
    );

    expect(screen.getByTestId('pathname').textContent).toBe('/');
    expect(screen.getByTestId('slot')).toBeTruthy();
  });
});

describe('Link (native seam)', () => {
  beforeEach(() => {
    stackNavigator.configure([]);
    vi.restoreAllMocks();
  });

  it('renders its children in place without a route manifest or href', () => {
    const { container, rerender } = render(<Link href="/a">child</Link>);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('child');

    stackNavigator.configure([{ pattern: '/', tag: 'home', title: 'Home' }]);
    rerender(<Link>child</Link>);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('child');
  });

  it('pushes through the seam on click, or replaces with `replace`', () => {
    stackNavigator.configure([{ pattern: '/', tag: 'home', title: 'Home' }]);
    const push = vi.spyOn(stackNavigator, 'push').mockImplementation(() => {});
    const replace = vi.spyOn(stackNavigator, 'replace').mockImplementation(() => {});
    const { rerender } = render(<Link href="/next">go</Link>);
    const anchor = screen.getByText('go');

    expect(anchor.dataset.seamLink).toBe('/next');
    fireEvent.click(anchor);
    expect(push).toHaveBeenCalledWith('/next');
    expect(replace).not.toHaveBeenCalled();

    rerender(
      <Link
        href="/next"
        replace>
        go
      </Link>,
    );
    fireEvent.click(screen.getByText('go'));
    expect(replace).toHaveBeenCalledWith('/next');
  });
});
