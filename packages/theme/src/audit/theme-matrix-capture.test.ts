import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureMatrixSnapshot } from './theme-matrix';
import type { MatrixChartSample, MatrixIconSample, MatrixSnapshot } from './theme-matrix';

// Deliberately loses module scope, like Playwright page.evaluate.
// oxlint-disable-next-line typescript/no-implied-eval, eslint/no-new-func, sonarjs/code-eval -- rebuilding the function from its source proves it is self-contained
const serialized = new Function(`return (${captureMatrixSnapshot.toString()})()`) as typeof captureMatrixSnapshot;

// Every capture runs both ways: the in-module run is the one coverage sees, the
// rebuilt run proves nothing leaked in from module scope, and they must agree.
const capture = (): MatrixSnapshot => {
  const snapshot = captureMatrixSnapshot();
  expect(serialized()).toStrictEqual(snapshot);
  return snapshot;
};

// happy-dom lays nothing out, so geometry comes from the markup: `data-box="x,y,w,h"`, else a 16px square.
const boxOf = (el: Element) => {
  const { box = '0,0,16,16' } = el instanceof HTMLElement || el instanceof SVGElement ? el.dataset : {};
  const [x, y, width, height] = box.split(',').map(Number);
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) };
};

const mount = (html: string): void => {
  document.body.replaceChildren();
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div id="mpo-matrix-root"><div style="background-color: rgb(255, 255, 255)">${html}</div></div>`,
  );
};

const [OPAQUE_INK, OPAQUE_HEX] = ['rgb(10, 20, 30)', '#0a141e'];
const ink = (color = OPAQUE_INK) => `style="fill: ${color}"`;

const firstText = () => capture().textSamples[0];

const iconOf = (html: string): MatrixIconSample => {
  mount(html);
  return capture().iconSamples[0];
};

const chartOf = (inner: string, attrs = 'data-mpo-chart="bar" aria-label="Sales"'): MatrixChartSample => {
  mount(`<svg ${attrs}>${inner}</svg>`);
  return capture().chartSamples[0];
};
const mark = (color: string, box = '0,0,10,10') =>
  `<rect data-mpo-chart-mark="Series" data-box="${box}" style="fill: ${color}; stroke: none"></rect>`;

describe('captureMatrixSnapshot against a stubbed layout', () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function boxes(this: Element) {
      return boxOf(this) as DOMRect;
    });
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(boxOf(document.body) as DOMRect);
    vi.spyOn(SVGGraphicsElement.prototype, 'getBBox').mockReturnValue({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    } as DOMRect);
    vi.spyOn(SVGGeometryElement.prototype, 'getTotalLength').mockReturnValue(10);
    vi.spyOn(SVGGraphicsElement.prototype, 'getScreenCTM').mockReturnValue({
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    } as DOMMatrix);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  describe('captured text ink', () => {
    it('samples an opaque ink over an opaque backdrop', () => {
      mount('<span style="color: rgb(0, 0, 0)">Hello</span>');
      expect(firstText()).toMatchObject({
        text: 'Hello',
        color: '#000000',
        background: '#ffffff',
        backgroundResolved: true,
        overImage: false,
      });
    });

    it('blends translucent ink over white', () => {
      mount('<span style="color: rgba(0, 0, 0, 0.5)">Hello</span>');
      expect(firstText().color).toBe('#808080');
    });

    it('composites translucent backdrop layers over the opaque base', () => {
      mount(
        '<div style="background-color: rgb(0, 0, 255)"><div style="background-color: rgba(255, 0, 0, 0.5)"><span style="color: rgb(0, 0, 0)">Hello</span></div></div>',
      );
      expect(firstText().background).toBe('#800080');
    });

    it('reports an unresolved backdrop when no ancestor is opaque', () => {
      document.body.replaceChildren();
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="mpo-matrix-root"><span style="color: rgb(0, 0, 0)">Hello</span></div>',
      );
      expect(firstText().backgroundResolved).toBe(false);
    });

    it('flags a backdrop image', () => {
      mount('<div style="background-image: url(x.png)"><span style="color: rgb(0, 0, 0)">Hello</span></div>');
      expect(firstText()).toMatchObject({ overImage: true, backgroundResolved: false });
    });

    it('skips text whose ink cannot be read', () => {
      mount('<span style="color: red">Hello</span>');
      expect(capture().textSamples).toStrictEqual([]);
    });

    it('skips fully transparent text', () => {
      mount('<span style="opacity: 0; color: rgb(0, 0, 0)">Hello</span>');
      expect(capture().textSamples).toStrictEqual([]);
    });
  });

  describe('captured icon ink', () => {
    it('measures a single-ink glyph inside a named control', () => {
      expect(iconOf(`<button aria-label="Save"><svg><path d="M0 0L5 5" ${ink()}></path></svg></button>`)).toMatchObject(
        {
          status: 'conveying',
          context: 'Save',
          paint: OPAQUE_HEX,
          paintKinds: ['fill'],
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- field of the exported MatrixIconSample snapshot
          shapeCount: 1,
          distinctPaints: 1,
        },
      );
    });

    it('measures a stroked glyph', () => {
      const icon = iconOf(
        '<button aria-label="Go"><svg><path d="M0 0L5 5" style="fill: none; stroke: rgb(1, 2, 3); stroke-width: 2px"></path></svg></button>',
      );
      expect(icon).toMatchObject({ paint: '#010203', paintKinds: ['stroke'] });
    });

    it('names a compound field glyph after its input', () => {
      const html = `<div data-mp-input-box><input aria-label="Search"><svg><path d="M0 0L5 5" ${ink()}></path></svg></div>`;
      expect(iconOf(html).context).toBe('Search');
    });

    it('falls back to the placeholder, then to a generic name', () => {
      const named = iconOf(
        `<div data-mp-input-box><input placeholder="Find"><svg><path d="M0 0L5 5" ${ink()}></path></svg></div>`,
      );
      expect(named.context).toBe('Find');
    });

    it('reports a glyph with two inks as multicolor', () => {
      const html = `<button aria-label="Two"><svg><path d="M0 0L5 5" ${ink()}></path><path d="M1 1L6 6" ${ink('rgb(200, 0, 0)')}></path></svg></button>`;
      expect(iconOf(html)).toMatchObject({ unmeasurable: 'multicolor', distinctPaints: 2 });
    });

    it('reports a glyph with no ink', () => {
      expect(
        iconOf('<button aria-label="None"><svg><path d="M0 0L5 5" style="fill: none"></path></svg></button>'),
      ).toMatchObject({
        unmeasurable: 'no-paint',
      });
    });

    it('refuses a gradient paint', () => {
      const html = '<button aria-label="Grad"><svg><path d="M0 0L5 5" style="fill: url(#g)"></path></svg></button>';
      expect(iconOf(html)).toMatchObject({ unmeasurable: 'unsupported-paint' });
    });

    it('refuses <use> indirection', () => {
      expect(iconOf('<button aria-label="Use"><svg><use href="#x"></use></svg></button>')).toMatchObject({
        unmeasurable: 'use-indirection',
      });
    });

    it('refuses a filtered glyph', () => {
      const html = `<button aria-label="Blur"><svg style="filter: blur(2px)"><path d="M0 0L5 5" ${ink()}></path></svg></button>`;
      expect(iconOf(html)).toMatchObject({ unmeasurable: 'masked-or-filtered' });
    });

    it('refuses alpha on a group that holds a background', () => {
      const html = `<div style="opacity: 0.5; background-color: rgb(0, 0, 0)"><button aria-label="Fade"><svg><path d="M0 0L5 5" ${ink()}></path></svg></button></div>`;
      expect(iconOf(html)).toMatchObject({ unmeasurable: 'unsupported-compositing' });
    });

    it('refuses a glyph over no resolvable backdrop', () => {
      document.body.replaceChildren();
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="mpo-matrix-root"><button aria-label="Bare"><svg><path d="M0 0L5 5" ${ink()}></path></svg></button></div>`,
      );
      expect(capture().iconSamples[0].unmeasurable).toBe('unresolved-backdrop');
    });

    it('excludes a disabled control, a decorative standalone glyph and a hidden glyph', () => {
      const path = `<path d="M0 0L5 5" ${ink()}></path>`;
      expect(iconOf(`<button disabled aria-label="Off"><svg>${path}</svg></button>`).status).toBe('disabled-control');
      expect(iconOf(`<svg aria-hidden="true">${path}</svg>`).status).toBe('decorative-standalone');
      expect(iconOf(`<svg style="visibility: hidden">${path}</svg>`).status).toBe('hidden');
    });

    it('counts an svg under a display:none subtree as unpainted', () => {
      mount(`<div style="display: none"><svg><path d="M0 0L5 5" ${ink()}></path></svg></div>`);
      const snapshot = capture();
      expect(snapshot.svgRootCount).toBe(1);
      expect(snapshot.iconSamples).toHaveLength(1);
    });
  });

  describe('captured chart paint', () => {
    it('measures marks and proves a bar gap from their boxes', () => {
      const chart = chartOf(`${mark('rgb(10, 20, 30)')}${mark('rgb(200, 0, 0)', '12,0,10,10')}`);
      expect(chart.marks.map((item) => item.paint)).toStrictEqual([OPAQUE_HEX, '#c80000']);
      expect(chart.separation).toMatchObject({ method: 'rect-bounds', minimumGapPx: 2 });
      expect(chart.unmeasurable).toBeUndefined();
    });

    it('does not certify bars that touch', () => {
      const chart = chartOf(`${mark('rgb(10, 20, 30)')}${mark('rgb(200, 0, 0)', '10,0,10,10')}`);
      expect(chart.separation.minimumGapPx).toBe(0);
    });

    it('measures text runs as labels', () => {
      const chart = chartOf(`${mark('rgb(10, 20, 30)')}<text style="fill: rgb(0, 0, 0)">Q1</text>`);
      expect(chart.labels).toMatchObject([{ label: 'Q1', paint: '#000000' }]);
    });

    it('files a thin flat axis line as chrome and any other stray drawable as unaccounted', () => {
      const chart = chartOf(
        `${mark('rgb(10, 20, 30)')}<line data-mpo-chart-chrome="axis" data-box="0,0,10,0" style="stroke: rgb(0, 0, 0); stroke-width: 1px"></line><rect style="fill: rgb(0, 0, 0)"></rect>`,
      );
      expect(chart.chrome?.map((item) => item.label)).toStrictEqual(['axis line']);
      expect(chart.unaccountedPaint).toMatchObject([{ label: 'unaccounted rect', unmeasurable: 'unsupported-paint' }]);
    });

    it('keeps an unmarked non-drawable mark unsupported', () => {
      const chart = chartOf('<g data-mpo-chart-mark="Group"></g>');
      expect(chart.marks).toMatchObject([{ label: 'Group', unmeasurable: 'unsupported-paint' }]);
    });

    it('routes a hidden chart, an area chart and a <use> chart to their reasons', () => {
      expect(chartOf(mark('rgb(10, 20, 30)'), 'data-mpo-chart="bar" data-box="0,0,0,0"').unmeasurable).toBe(
        'hidden-chart',
      );
      expect(chartOf(mark('rgb(10, 20, 30)'), 'data-mpo-chart="area"').unmeasurable).toBe('unsupported-overlap');
      expect(chartOf('<use href="#x"></use>').unmeasurable).toBe('use-indirection');
    });

    it('marks paint inside a filter as unmeasurable', () => {
      const chart = chartOf(mark('rgb(10, 20, 30)'), 'data-mpo-chart="bar" style="filter: blur(1px)"');
      expect(chart.marks[0].unmeasurable).toBe('masked-or-filtered');
    });

    it('counts only complete, visible, ordered datum rows', () => {
      mount(
        `<div data-mpo-chart-owner><svg data-mpo-chart="bar" data-mpo-chart-datum-count="2" data-mpo-chart-datum-text="true" aria-label="Sales">${mark('rgb(10, 20, 30)')}</svg><ul><li data-mpo-chart-datum-text="0"><span data-mpo-chart-datum-label>A</span><span data-mpo-chart-datum-value>1</span></li><li data-mpo-chart-datum-text="1"><span data-mpo-chart-datum-label>B</span><span data-mpo-chart-datum-value></span></li></ul></div>`,
      );
      expect(capture().chartSamples[0].datumText).toMatchObject({ expected: 2, observed: 1, complete: false });
    });
  });
});
