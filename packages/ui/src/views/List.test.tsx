import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { defaultKnobs, Preset, resolveKnobs } from '@repo/theme';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { List, ListRow, ListRowMeta, useListItemState } from './List';
import type { ListHotkeys, ListItemState, ListProps, ListRowProps } from './List';

// oxlint-disable-next-line sonarjs/no-wildcard-import -- the test enumerates the module's runtime exports, which only a namespace import exposes
import * as ViewExports from './index';

/** The declaration the node's own classes paint for `prop`, as a 0/1-item list. */
const painted = (el: Element, prop: string): string[] => {
  const value = paintedDecl(el, prop);
  return value === undefined ? [] : [value];
};

const documents = [
  { id: '1', title: 'Q3 Vendor Contract' },
  { id: '2', title: 'Onboarding Checklist' },
  { id: '3', title: 'Invoice 1842' },
];

const titleColor = (title: string, accent: 'high' | 'low' | 'medium'): string[] => {
  const { getByText } = renderWithProviders(
    <Preset overrides={{ textAccent: accent }}>
      <ListRow title={title} />
    </Preset>,
  );
  return painted(getByText(title), 'color');
};

const metaColor = (label: string, accent: 'high' | 'low'): string[] => {
  const { getByText } = renderWithProviders(
    <Preset overrides={{ textAccent: accent }}>
      <ListRowMeta>{label}</ListRowMeta>
    </Preset>,
  );
  return painted(getByText(label), 'color');
};

const rows = (overrides: { borderRadius: 'none' | 'large' | 'full'; space: 'small' | 'medium' }) => {
  renderWithProviders(
    <Preset overrides={overrides}>
      <List
        items={documents}
        aria-label="Documents"
        renderItem={(item) => <ListRow title={item.title} />}
        height={300}
        estimateSize={50}
      />
    </Preset>,
  );
  const found = screen.getAllByRole('listitem').map((row) => ({
    corners: [
      ['borderEndEndRadius', 'border-end-end-radius'],
      ['borderStartStartRadius', 'border-start-start-radius'],
    ]
      .map(([name, prop]) => `${name}-${paintedDecl(row, prop) ?? ''}`)
      .filter((a) => /Radius-\d+px$/u.test(a)),
    container: row.dataset.constraintContainer,
    position: row.dataset.stackPosition,
  }));
  cleanup();
  return found;
};

describe('List suite', () => {
  afterEach(cleanup);

  describe('List named exports', () => {
    it('exports List, ListRow, ListRowMeta, and useListItemState from the views barrel', () => {
      expect(ViewExports).toHaveProperty('List');
      expect(ViewExports).toHaveProperty('ListRow');
      expect(ViewExports).toHaveProperty('ListRowMeta');
      expect(ViewExports).toHaveProperty('useListItemState');
    });

    it('keeps the public types as named exports (not a default)', () => {
      expect(List).toBeTypeOf('function');
      expect(ListRow).toBeTypeOf('function');
      expect(ListRowMeta).toBeTypeOf('function');
      expect(useListItemState).toBeTypeOf('function');
      void (null as unknown as ListProps<unknown>);
      void (null as unknown as ListRowProps);
      void (null as unknown as ListItemState);
      void (null as unknown as ListHotkeys);
    });
  });

  describe('ListRow title — weight 400 on the TEXT NODE (§6.1)', () => {
    it('does not paint 500 or 600 on the title text node', () => {
      renderWithProviders(<ListRow title="Q3 Vendor Contract" />);
      const textNode = screen.getByText('Q3 Vendor Contract');
      const weight = painted(textNode, 'font-weight');
      expect(weight.length).toBeGreaterThan(0);
      expect(weight.join(' ')).not.toMatch(/500|600|weight-5|weight-6|fow-5|fow-6/u);
    });
  });

  describe('ListRow icon — size recipe, not a private pixel table', () => {
    it('passes the controlIcon size into the leading glyph', () => {
      let received: number | undefined;
      const ProbeIcon = ({ size }: { size?: number }) => {
        // oxlint-disable-next-line react/globals -- the probe exists to record the size prop it was given
        received = size;
        return <span data-testid="probe-icon" />;
      };
      renderWithProviders(
        <ListRow
          icon=<ProbeIcon />
          title="Architecture RFC"
        />,
      );
      const expected = resolveKnobs(defaultKnobs).knobProps.controlIcon.width;
      expect(received).toBe(expected);
    });
  });

  describe('List keyboard selection chrome', () => {
    it('marks the filled row data-selected and the keyboard row data-focused', () => {
      renderWithProviders(
        <List
          items={documents}
          aria-label="Documents"
          renderItem={(item) => <ListRow title={item.title} />}
          height={300}
          estimateSize={50}
        />,
      );
      const container = screen.getByRole('list');
      fireEvent.keyDown(container, { key: 'ArrowDown' });
      const focused = container.querySelector('[data-focused]');
      expect(focused).not.toBeNull();
      expect(focused).toHaveAttribute('data-selected');
      expect(focused!.textContent).toContain('Q3 Vendor Contract');
    });
  });

  describe('ListRow ink — textAccent reaches the TEXT NODE (F11 / data-chrome honor)', () => {
    it('changes title color on a textAccent flip', () => {
      const high = titleColor('ink-high', 'high');
      const low = titleColor('ink-low', 'low');
      expect(high).not.toHaveLength(0);
      expect(low).not.toHaveLength(0);
      expect(high).not.toStrictEqual(low);
    });

    it('low and medium share the AA legibility floor on the title', () => {
      const low = titleColor('ink-floor-low', 'low');
      const medium = titleColor('ink-floor-medium', 'medium');
      expect(low).toStrictEqual(medium);
    });

    it('moves ListRowMeta default ink with textAccent', () => {
      const high = metaColor('meta-high', 'high');
      const low = metaColor('meta-low', 'low');
      expect(high).not.toHaveLength(0);
      expect(low).not.toHaveLength(0);
      expect(high).not.toStrictEqual(low);
    });
  });

  describe('List rows are a CONTAINER-CAP stack', () => {
    it('caps the outer corners at the row padding at full, square inside', () => {
      const [first, middle, last] = rows({ borderRadius: 'full', space: 'medium' });
      expect(first.corners).toStrictEqual(['borderEndEndRadius-0px', 'borderStartStartRadius-18px']);
      expect(middle.corners).toStrictEqual(['borderEndEndRadius-0px', 'borderStartStartRadius-0px']);
      expect(last.corners).toStrictEqual(['borderEndEndRadius-18px', 'borderStartStartRadius-0px']);
    });

    it('caps large at 13 under space small', () => {
      const [first] = rows({ borderRadius: 'large', space: 'small' });
      expect(first.corners).toContain('borderStartStartRadius-13px');
    });

    it('declares each row a StackedRow with its position', () => {
      expect(rows({ borderRadius: 'large', space: 'small' }).map((r) => [r.container, r.position])).toStrictEqual([
        ['StackedRow', 'first'],
        ['StackedRow', 'middle'],
        ['StackedRow', 'last'],
      ]);
    });
  });
});
