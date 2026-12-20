import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// oxlint-disable-next-line sonarjs/no-wildcard-import -- the test enumerates the module's runtime exports, which only a namespace import exposes
import * as KanbanModule from './Kanban';
import { Kanban } from './Kanban';
import type { KanbanColumn } from './Kanban';

// oxlint-disable-next-line vitest/prefer-import-in-mock -- factory is a partial stub of the module; a typed import() would require the full module shape
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (opts: { count: number; estimateSize: () => number }) => {
    const size = opts.estimateSize();
    const items = Array.from({ length: opts.count }, (_, i) => ({
      index: i,
      key: String(i),
      start: i * size,
      end: (i + 1) * size,
      size,
    }));
    return {
      getVirtualItems: () => items,
      getTotalSize: () => opts.count * size,
      measureElement: () => {},
      isScrolling: false,
      scrollToIndex: () => {},
    };
  },
}));

const radiusClassOn = (el: HTMLElement | null): string | undefined => {
  let node = el;
  for (let i = 0; i < 16 && node; i += 1) {
    const found = paintedDecl(node, ['border-top-left-radius', 'border-radius']);
    if (found !== undefined) {
      return found;
    }
    node = node.parentElement;
  }
  return undefined;
};

describe('Kanban suite', () => {
  afterEach(cleanup);

  const columns: KanbanColumn<{ id: string; title: string }>[] = [
    {
      id: 'todo',
      title: 'To Do',
      color: 'blue9',
      items: [{ id: '1', title: 'Task 1' }],
    },
    {
      id: 'done',
      title: 'Done',
      items: [{ id: '2', title: 'Task 2' }],
    },
  ];

  const columnRadius = (overrides: Parameters<typeof Preset>[0]['overrides']) => {
    renderWithProviders(
      <Preset overrides={overrides}>
        <Kanban
          columns={columns}
          renderCard={(item) => <span>{item.title}</span>}
        />
      </Preset>,
    );
    const found = radiusClassOn(document.querySelector<HTMLElement>("[data-kanban-column='todo']"));
    cleanup();
    return found;
  };

  describe('Kanban exports', () => {
    it('exposes only named exports', () => {
      expect(KanbanModule).toHaveProperty('Kanban');
      expect(KanbanModule).not.toHaveProperty('default');
    });
  });

  describe('Kanban design law', () => {
    it('declares the column status dot as R-PILL and paints it only when color is set', () => {
      const { container } = renderWithProviders(
        <Kanban
          columns={columns}
          renderCard={(item) => <span>{item.title}</span>}
        />,
      );

      const dots = container.querySelectorAll<HTMLElement>('[data-radius-part="Kanban column dot"]');
      expect(dots).toHaveLength(1);
      expect(dots[0]?.dataset.radiusClass).toBe('R-PILL');
      expect(container.querySelectorAll('[data-kanban-column-stripe]')).toHaveLength(0);
    });

    it('does not leak Card dataSet onto the web card host', () => {
      const { container } = renderWithProviders(
        <Kanban
          columns={columns}
          renderCard={(item) => <span>{item.title}</span>}
        />,
      );
      const cards = container.querySelectorAll('[data-kanban-card]');
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        expect(card.hasAttribute('dataset')).toBe(false);
      }
    });

    it('lets the radius knob reshape cards and column frames', () => {
      const { rerender } = renderWithProviders(
        <Preset overrides={{ borderRadius: 'full' }}>
          <Kanban
            columns={columns}
            renderCard={(item) => <span>{item.title}</span>}
          />
        </Preset>,
      );
      const fullCard = radiusClassOn(screen.getByText('Task 1'));
      const fullColumn = radiusClassOn(document.querySelector<HTMLElement>("[data-kanban-column='todo']"));

      rerender(
        <Preset overrides={{ borderRadius: 'none' }}>
          <Kanban
            columns={columns}
            renderCard={(item) => <span>{item.title}</span>}
          />
        </Preset>,
      );
      const noneCard = radiusClassOn(screen.getByText('Task 1'));
      const noneColumn = radiusClassOn(document.querySelector<HTMLElement>("[data-kanban-column='todo']"));

      expect(fullCard).toBeDefined();
      expect(noneCard).toBeDefined();
      expect(fullCard).not.toBe(noneCard);
      expect(fullColumn).toBeDefined();
      expect(noneColumn).toBeDefined();
      expect(fullColumn).not.toBe(noneColumn);
    });

    it('caps the padded column frame at its own padding (CONTAINER-CAP)', () => {
      expect(columnRadius({ borderRadius: 'full', space: 'medium' })).toBe('18px');
      expect(columnRadius({ borderRadius: 'large', space: 'small' })).toBe('13px');
    });

    it('does not paint raw input-surface borders on the column frame', () => {
      renderWithProviders(
        <Kanban
          columns={columns}
          renderCard={(item) => <span>{item.title}</span>}
        />,
      );
      const column = document.querySelector<HTMLElement>("[data-kanban-column='todo']")!;
      expect(column).toBeTruthy();
      const { className } = column;
      expect(className).not.toMatch(/_bw-/u);
    });
  });
});
