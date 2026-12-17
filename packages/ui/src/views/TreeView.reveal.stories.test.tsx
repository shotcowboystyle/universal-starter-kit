/**
 * The reveal stories are interactive fixtures for the controlled-reveal and
 * retained-scroll contracts; their controls must drive the state they print.
 */
import { renderWithProviders } from '@repo/test-utils';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { TreeViewProps } from './TreeView';
import { ControlledReveal, RetainedScroll } from './TreeView.reveal.stories';

const press = (label: string) => {
  fireEvent.click(screen.getByText(label));
};

const baseArgs: TreeViewProps = { nodes: [], height: 240, ariaLabel: 'Reveal fixture' };

const renderControlled = () => renderWithProviders(ControlledReveal.render(baseArgs));

const renderRetained = () => renderWithProviders(RetainedScroll.render({ ...baseArgs, ...RetainedScroll.args }));

describe('ControlledReveal story', () => {
  afterEach(cleanup);

  it('starts without a request', () => {
    renderControlled();
    expect(screen.getByText(/Request: none/u)).toBeInTheDocument();
    expect(screen.getByText(/Measured completion: none/u)).toBeInTheDocument();
  });

  it('issues a numbered reveal request for the chosen item', () => {
    renderControlled();
    press('Reveal last item');
    expect(screen.getByText(/Request: 1/u)).toBeInTheDocument();
    expect(screen.getByText(/Target: item-499/u)).toBeInTheDocument();
    press('Reveal first item');
    expect(screen.getByText(/Request: 2/u)).toBeInTheDocument();
    expect(screen.getByText(/Target: item-0/u)).toBeInTheDocument();
  });

  it('collapses the archive branch back to the other folder', () => {
    renderControlled();
    press('Collapse archive');
    expect(screen.getByText(/Expanded: other$/u)).toBeInTheDocument();
  });

  it('toggles tree visibility and expansion deferral', () => {
    renderControlled();
    press('Hide tree');
    expect(screen.getByText('Show tree')).toBeInTheDocument();
    press('Defer expansion');
    expect(screen.getByText('Accept expansion immediately')).toBeInTheDocument();
  });
});

describe('RetainedScroll story', () => {
  afterEach(cleanup);

  it('shows the fallback offset and the mounted state', () => {
    renderRetained();
    expect(screen.getByText(/Initial fallback: 640.5/u)).toBeInTheDocument();
    expect(screen.getByText(/Mounted: true/u)).toBeInTheDocument();
    expect(screen.getByText(/Retained observed offset: none/u)).toBeInTheDocument();
  });

  it('unmounts and remounts the tree', () => {
    renderRetained();
    press('Unmount tree');
    expect(screen.getByText(/Mounted: false/u)).toBeInTheDocument();
    press('Mount tree');
    expect(screen.getByText(/Mounted: true/u)).toBeInTheDocument();
  });

  it('keeps a pending reveal request across a remount', () => {
    renderRetained();
    press('Remount with reveal');
    expect(screen.getByText(/Pending reveal: 1/u)).toBeInTheDocument();
  });

  it('swaps data, visibility and viewport height', () => {
    renderRetained();
    press('Remount without data');
    press('Deliver data');
    press('Hide tree');
    expect(screen.getByText('Show tree')).toBeInTheDocument();
    press('Double viewport height');
    expect(screen.getByText('Use configured height')).toBeInTheDocument();
  });
});
