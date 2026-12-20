import { renderWithProviders } from '@repo/test-utils';
import { createThemesBuilder, defaultAccentTheme, defaultBaseTheme, defaultBuilderOptions } from '@repo/theme';
import { defaultConfig as configWithoutAnimations } from '@tamagui/config/v5';
import { animationsCSS } from '@tamagui/config/v5-css';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ChangeEvent, ReactElement } from 'react';
import { TamaguiProvider, createTamagui } from 'tamagui';
import { describe, expect, it, vi } from 'vitest';

import { paintedDecl } from '../../shared/painted-css.test-helper';

import { FileUpload } from './index';
import type { FileUploadHandler } from './index';

// The stock @tamagui/config themes used by renderWithProviders carry a
// different ramp than the house builder. The bento-derived dropzone asserts
// TOKEN-level treatment ($color9 dash, $color3/$color6 disabled wash, $color12
// remove disc), so mount the house builder's generated themes — the same
// ones the app config uses — and read the per-scheme values off the theme
// table itself (the Progress intent-spec precedent).
// `onChange` is typed as the field value intersected with the DOM change handler.
type OnChangeArg = File | ChangeEvent<HTMLDivElement> | null;

const houseThemes = createThemesBuilder(defaultBaseTheme, defaultAccentTheme, defaultBuilderOptions).themes();

const houseConfig = createTamagui({
  ...configWithoutAnimations,
  animations: animationsCSS,
  themes: houseThemes,
});

const renderWithHouseThemes = (ui: ReactElement, scheme: 'light' | 'dark' = 'light') =>
  render(
    <TamaguiProvider
      config={houseConfig}
      defaultTheme={scheme}
      disableInjectCSS>
      {ui}
    </TamaguiProvider>,
  );

const getEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(selector);
  if (el === null) {
    throw new Error(`No element matches ${selector}`);
  }
  return el;
};

const getZone = (container: Element): HTMLElement => getEl(container, '[data-file-upload="dropzone"]');

// jsdom ships no object-URL support; the preview tests need one.
const ensureObjectUrlStubs = () => {
  if (URL.createObjectURL === undefined) {
    Object.assign(URL, { createObjectURL: () => 'blob:mock', revokeObjectURL: vi.fn<(url: string) => void>() });
  }
};

type Side = 'top' | 'bottom' | 'left' | 'right';

const borderWidthPx = (el: HTMLElement, side: Side): number => {
  const width = paintedDecl(el, [`border-${side}-width`]);
  // No declaration means the side falls through to the UA initial, which is
  // exactly the defect — report it as such, not as 0.
  if (width === undefined) {
    return Number.NaN;
  }
  return Number(width.replace(/px$/u, ''));
};

const BORDER_TOP_COLOR = ['border-color', 'border-top-color'];
const BORDER_TOP_STYLE = ['border-style', 'border-top-style'];
const BORDER_TOP_WIDTH = ['border-width', 'border-top-width'];

const pickFile = async (container: Element, file: File) => {
  const input = getEl(container, "input[type='file']");
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
};

describe(FileUpload, () => {
  it('should render placeholder and upload button text', () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        placeholder="Upload your file"
        buttonText="Pick file"
        name="attachment"
      />,
    );

    expect(result.findTextElement('Attachment')).toBeDefined();
    expect(result.findTextElement('Upload your file')).toBeDefined();
    expect(result.findTextElement('Pick file')).toBeDefined();
  });

  it('fires canonical onChange and the deprecated onValueChange alias once when a file is chosen', async () => {
    const onChange = vi.fn<(value: OnChangeArg) => void>();
    const onValueChange = vi.fn<(value: OnChangeArg) => void>();
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
        onChange={onChange}
        // oxlint-disable-next-line typescript/no-deprecated -- this test covers the deprecated alias
        onValueChange={onValueChange}
      />,
    );

    const input = getEl(result.container, "input[type='file']");
    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(file);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(file);
  });

  it('associates the label with the dropzone (htmlFor resolves, aria-labelledby names it)', () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );

    const label = getEl(result.container, 'label[for]');
    expect(label.textContent).toContain('Attachment');
    const forId = label.getAttribute('for') ?? '';
    const dropzone = getEl(result.container, `[id="${forId}"]`);
    expect(dropzone.getAttribute('role')).toBe('button');
    const labelledBy = dropzone.getAttribute('aria-labelledby');
    expect(labelledBy).toBe(`${forId}-label`);
    expect(getEl(document.body, `[id="${forId}-label"]`).textContent).toContain('Attachment');
  });

  it('keeps an aria-label fallback on the dropzone when no label is given', () => {
    const result = renderWithProviders(<FileUpload name="attachment" />);
    const dropzone = getZone(result.container);
    expect(dropzone.getAttribute('aria-label')).toBeTruthy();
    expect(dropzone.getAttribute('aria-labelledby')).toBeNull();
  });

  it('paints the house ring on keyboard focus and suppresses the UA outline on pointer focus', () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    const dropzone = getZone(result.container);

    fireEvent.pointerDown(document.body);
    fireEvent.focus(dropzone);
    expect(dropzone.dataset.kbRing).toBeUndefined();

    fireEvent(dropzone, new FocusEvent('blur'));
    fireEvent.keyDown(document.body, { key: 'Tab', code: 'Tab' });
    fireEvent.focus(dropzone);
    expect(dropzone.dataset.kbRing).toBe('true');
  });

  // Regression: `data-kb-ring="true"` proved the STATE, never the paint.
  // The frame's ring kill is a `:focus-visible` rule; a keyboard-origin focus
  // matches `:focus-visible` too, so the base-state ring atom lost on
  // specificity and the browser computed outline-width 0px while every
  // assertion passed. Measured on the Storybook harness, not read off source.
  // The ring must therefore also win INSIDE the focus-visible layer.
  it('beats its own focus-visible kill — the ring wins in the layer that suppresses it', () => {
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    const zone = getZone(container);
    fireEvent.keyDown(document.body, { key: 'Tab', code: 'Tab' });
    fireEvent.focus(zone);
    expect(zone.dataset.kbRing).toBe('true');

    // Base-state ring (2px solid $outlineColor at offset 0).
    expect(paintedDecl(zone, 'outline-width')).toBe('2px');
    expect(paintedDecl(zone, 'outline-style')).toBe('solid');
    expect(paintedDecl(zone, 'outline-offset')).toBe('0px');

    // …restated in the focus-visible layer, so the kill cannot outrank it.
    // …and the zeroing values are gone from that layer while the ring is up.
    expect(paintedDecl(zone, 'outline-width', 'focus-visible')).toBe('2px');
    expect(paintedDecl(zone, 'outline-style', 'focus-visible')).toBe('solid');
  });

  it('keeps Choose File out of the tab order so the dropzone is the one stop', () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
        buttonText="Pick file"
      />,
    );
    const pick = result.findTextElement('Pick file');
    const pickControl = pick?.closest('[role="button"]');
    expect(pickControl?.getAttribute('tabindex')).toBe('-1');
  });

  it('shows a drop overlay on drag enter without changing the dropzone border width', () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    const dropzone = getZone(result.container);
    const restWidth = getComputedStyle(dropzone).borderTopWidth;

    fireEvent.dragEnter(dropzone, {
      dataTransfer: { files: [], types: ['Files'] },
    });

    expect(dropzone.dataset.dragOver).toBe('true');
    expect(result.container.querySelector('[data-file-upload="overlay"]')).toBeTruthy();
    expect(result.findTextElement('Drop a file to upload')).toBeDefined();
    expect(getComputedStyle(dropzone).borderTopWidth).toBe(restWidth);
  });

  it('keeps per-file remove in the tab order after a file is chosen', async () => {
    const result = renderWithProviders(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    const input = getEl(result.container, "input[type='file']");
    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    const dropzone = getZone(result.container);
    const nested = [...dropzone.querySelectorAll('[role="button"]')].filter((el) => el !== dropzone);
    const removeStops = nested.filter((el) => el.getAttribute('tabindex') !== '-1');
    expect(removeStops.length).toBeGreaterThan(0);
  });
});

// ── Bento-derived dropzone treatment ──────────────────────────────────
// Boards media-01..04 are the numeric spec. Assertions
// ride Tamagui's atomic classes (token-level — the classes name the token and
// the scheme flips the var) plus the house theme table for per-scheme values,
// the Progress intent-spec precedent.
describe('FileUpload bento-derived dropzone', () => {
  it.each(['light', 'dark'] as const)(
    'draws the dash 1px DASHED $color9 in the %s scheme (boards: rgb(77,77,77) light / rgb(133,133,133) dark)',
    (scheme) => {
      const { container } = renderWithHouseThemes(
        <FileUpload
          label="Attachment"
          name="attachment"
        />,
        scheme,
      );
      const zone = getZone(container);
      // The dash rides the legible $color9 step, not the near-invisible
      // $borderColor hairline the pre-Bento zone drew.
      expect(paintedDecl(zone, BORDER_TOP_COLOR)).toBe('var(--color9)');
      // 1px DASHED (media-01 dz-rest: borderTopWidth 1px, borderTopStyle dashed)
      expect(paintedDecl(zone, BORDER_TOP_STYLE)).toBe('dashed');
      expect(paintedDecl(zone, BORDER_TOP_WIDTH)).toBe('1px');
      // The token resolves to a real per-scheme value on the house table, and
      // it is NOT the $borderColor tier the old dash used.
      const theme = houseThemes[scheme];
      expect(theme.color9).toBeTruthy();
      expect(theme.color9).not.toBe(theme.borderColor);
    },
  );

  it.each(['light', 'dark'] as const)(
    'keeps the zone ground transparent at rest in the %s scheme; only the disabled wash paints it',
    (scheme) => {
      const rest = renderWithHouseThemes(
        <FileUpload
          label="Attachment"
          name="attachment"
        />,
        scheme,
      );
      const restZone = getZone(rest.container);
      // Transparent ground: no rest-state background atom other than
      // `transparent` (hover/press state atoms are allowed — the held mpo
      // $color4 hover flood is a state, not a ground).
      expect(paintedDecl(restZone, 'background-color')).toBe('transparent');

      const disabled = renderWithHouseThemes(
        <FileUpload
          label="Attachment"
          name="attachment"
          disabled
        />,
        scheme,
      );
      const disabledZone = getZone(disabled.container);
      // keepLabel surface wash: $color3 fill on a $color6 edge.
      expect(paintedDecl(disabledZone, 'background-color')).toBe('var(--color3)');
      expect(paintedDecl(disabledZone, BORDER_TOP_COLOR)).toBe('var(--color6)');
    },
  );

  it('renders no standalone glyph — the CTA carries the upload mark inside the 44 control', () => {
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    const zone = getZone(container);
    // The CTA is the house 44 control (held exception: Bento draws 36/$3).
    const cta = getEl(zone, '[data-mp-button-height]');
    expect(cta).toBeTruthy();
    expect(cta.dataset.mpButtonHeight).toBe('44');
    // Every svg in the empty zone lives INSIDE the CTA — no standalone glyph.
    const svgs = [...zone.querySelectorAll('svg')];
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) {
      expect(cta.contains(svg)).toBe(true);
    }
    // The caption sits below the CTA in the zone.
    expect(zone.textContent).toContain('Drag a file into this area');
  });

  it('renders picked files as in-zone rows: name, bold size line, filled $color12 remove disc (32 painted, hitSlop 44)', async () => {
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    await pickFile(container, new File(['hello'], 'hello.txt', { type: 'text/plain' }));

    const zone = getZone(container);
    // Rows live IN the zone, parted by the same dashed $color9 hairline —
    // not the pre-Bento solid $color8 divider.
    const flist = getEl(zone, '[data-file-upload="files"]');
    expect(flist).toBeTruthy();
    expect(paintedDecl(flist, BORDER_TOP_COLOR)).toBe('var(--color9)');
    expect(paintedDecl(flist, BORDER_TOP_STYLE)).toBe('dashed');

    // Name renders at body; the size is a SECOND LINE, BOLD.
    expect(flist.textContent).toContain('hello.txt');
    const sizeLine = [...flist.querySelectorAll<HTMLElement>('span, div, p')].find((el) =>
      /^5 Bytes$/u.test(el.textContent ?? ''),
    );
    expect(sizeLine).toBeDefined();
    expect(sizeLine === undefined ? undefined : getComputedStyle(sizeLine).fontWeight).toBe('700');

    // Remove: a circular filled $color12 disc painted at nestedControl (32)
    // with hitSlop restoring the 44 floor (data-mp-press-slop 6 → 32+12=44).
    const remove = getEl(flist, '[aria-label="Remove hello.txt"]');
    expect(remove).toBeTruthy();
    expect(remove.dataset.nestedPx).toBe('32');
    expect(remove.dataset.mpPressSlop).toBe('6');
    expect(paintedDecl(remove, 'background-color')).toBe('var(--color12)');
    // The inverse ✕ rides inside the disc.
    expect(remove.querySelector('svg')).toBeTruthy();
    // The caption is dropped once files exist; the CTA stays.
    expect(zone.textContent).not.toContain('Drag a file into this area');
    expect(zone.textContent).toContain('Choose File');
  });

  it('hangs the file list off ONE top hairline — bottom/left/right are 0, not the UA 3px initial', async () => {
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
      />,
    );
    await pickFile(container, new File(['hello'], 'hello.txt', { type: 'text/plain' }));

    const zone = getZone(container);
    const flist = getEl(zone, '[data-file-upload="files"]');
    expect(flist).toBeTruthy();

    // The frame declares `borderStyle: dashed` for all four sides. A side that
    // declares no width therefore does not render nothing — it renders the CSS
    // initial `medium` (3px) in `currentColor` ($color12), which is a heavy
    // dashed BOX around the picked files instead of the one hairline the
    // divider contract asks for.
    expect(borderWidthPx(flist, 'top')).toBe(1);
    for (const side of ['bottom', 'left', 'right'] as const) {
      expect(borderWidthPx(flist, side)).toBe(0);
    }
  });

  it('keeps compact a space-only dial — CTA stays 44 and remove stays nested 32', async () => {
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        compact
      />,
    );
    const zone = getZone(container);
    const cta = getEl(zone, '[data-mp-button-height]');
    expect(cta.dataset.mpButtonHeight).toBe('44');

    await pickFile(container, new File(['hello'], 'hello.txt', { type: 'text/plain' }));
    const remove = getEl(zone, '[aria-label="Remove hello.txt"]');
    expect(remove.dataset.nestedPx).toBe('32');
    expect(remove.dataset.mpPressSlop).toBe('6');
  });

  it('renders image picks with an in-zone preview thumb at the nested-chrome step', async () => {
    ensureObjectUrlStubs();
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        accept="image/*"
        showPreview
      />,
    );
    await pickFile(container, new File(['fake-png-bytes'], 'diagram.png', { type: 'image/png' }));

    const zone = getZone(container);
    const flist = getEl(zone, '[data-file-upload="files"]');
    expect(flist).toBeTruthy();
    const thumb = getEl(flist, 'img');
    expect(thumb).toBeTruthy();
    expect(thumb.getAttribute('alt')).toBe('diagram.png');

    // AC-4 image clause (Bento Image Picker): an image pick is a TILE in the
    // in-zone grid, not a row — the thumb IS the tile, and the remove disc
    // rides its top-right corner (absolute, negative inset) instead of
    // trailing on a row. Same 32/hitSlop-44 disc the rows carry.
    const grid = getEl(flist, '[data-file-upload="tiles"]');
    expect(grid).toBeTruthy();
    const tile = getEl(grid, '[data-file-upload="tile"]');
    expect(tile).toBeTruthy();
    expect(tile.contains(thumb)).toBe(true);
    const remove = getEl(tile, '[aria-label="Remove diagram.png"]');
    expect(remove).toBeTruthy();
    expect(remove.dataset.nestedPx).toBe('32');
    expect(remove.dataset.mpPressSlop).toBe('6');
    const corner = getEl(tile, '[data-file-upload="tile-remove"]');
    expect(corner).toBeTruthy();
    expect(corner.contains(remove)).toBe(true);
    expect(getComputedStyle(corner).position).toBe('absolute');
    // No size line inside a tile: Bento's populated Image Picker is thumbs only.
    expect(tile.textContent ?? '').not.toMatch(/Bytes|KB|MB/u);
  });

  it('keeps non-image picks as rows while images tile — one list, two treatments', async () => {
    ensureObjectUrlStubs();
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        multiple
        showPreview
      />,
    );
    await pickFile(container, new File(['fake-png-bytes'], 'diagram.png', { type: 'image/png' }));
    await pickFile(container, new File(['hello'], 'notes.txt', { type: 'text/plain' }));

    const zone = getZone(container);
    const flist = getEl(zone, '[data-file-upload="files"]');
    const tiles = flist.querySelectorAll('[data-file-upload="tile"]');
    expect(tiles).toHaveLength(1);
    // The text file is a row with its bold size line and trailing disc, outside the grid.
    const grid = getEl(flist, '[data-file-upload="tiles"]');
    const rowRemove = getEl(flist, '[aria-label="Remove notes.txt"]');
    expect(rowRemove).toBeTruthy();
    expect(grid.contains(rowRemove)).toBe(false);
    expect(flist.textContent).toContain('notes.txt');
  });
});

// ── Transfer lifecycle ────────────────────────────────────────────────
// A chosen file used to jump straight into the populated list. The
// in-flight row (name, size, progress, cancel) sits between choose and
// commit; a transport failure keeps the file visible with retry + remove
// and does not clear siblings. Cancel drops only the in-flight row.
describe('FileUpload transfer lifecycle', () => {
  it('renders an in-flight row (name, size, progress, cancel) between choose and populated', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<null>();
    const onChange = vi.fn<(value: OnChangeArg) => void>();
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        onChange={onChange}
        onUpload={async (_file, { onProgress }) => {
          onProgress(42);
          await held;
        }}
      />,
    );

    await pickFile(container, new File(['hello'], 'restore-log.txt', { type: 'text/plain' }));

    const flist = getEl(container, '[data-file-upload="files"]');
    expect(flist).toBeTruthy();
    expect(flist.textContent).toContain('restore-log.txt');
    expect(flist.textContent).toMatch(/5 Bytes/u);
    const bar = getEl(flist, '[data-file-upload="progress"]');
    expect(bar).toBeTruthy();
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(flist.querySelector('[aria-label="Cancel restore-log.txt"]')).toBeTruthy();
    expect(flist.querySelector('[aria-label="Remove restore-log.txt"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    release(null);
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Remove restore-log.txt"]')).toBeTruthy();
    });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'restore-log.txt' }));
  });

  it('renders a failed row with retry and remove, leaving committed files intact', async () => {
    const onUpload = vi.fn<FileUploadHandler>(async (file) => {
      if (file.name === 'wazuh-dump.sql') {
        throw new Error('413 Payload Too Large');
      }
    });
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        multiple
        onUpload={onUpload}
      />,
    );

    await pickFile(container, new File(['ok'], 'compose01.txt', { type: 'text/plain' }));
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Remove compose01.txt"]')).toBeTruthy();
    });

    await pickFile(container, new File(['big'], 'wazuh-dump.sql', { type: 'text/plain' }));
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Retry wazuh-dump.sql"]')).toBeTruthy();
    });

    const flist = getEl(container, '[data-file-upload="files"]');
    expect(flist.textContent).toContain('413 Payload Too Large');
    expect(flist.textContent).toContain('Try again or remove the file');
    expect(flist.querySelector('[aria-label="Remove compose01.txt"]')).toBeTruthy();
    expect(flist.querySelector('[aria-label="Remove wazuh-dump.sql"]')).toBeTruthy();
    expect(flist.querySelector('[data-transfer-status="failed"]')).toBeTruthy();
  });

  it('cancel during transfer removes the in-flight row without touching committed files', async () => {
    const { promise: held, resolve: hold } = Promise.withResolvers<null>();
    const onChange = vi.fn<(value: OnChangeArg) => void>();
    const onUpload = vi.fn<FileUploadHandler>(async (file, { onProgress }) => {
      if (file.name === 'in-flight.bin') {
        onProgress(10);
        await held;
      }
    });
    const { container } = renderWithHouseThemes(
      <FileUpload
        label="Attachment"
        name="attachment"
        multiple
        onChange={onChange}
        onUpload={onUpload}
      />,
    );

    await pickFile(container, new File(['ok'], 'kept.txt', { type: 'text/plain' }));
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Remove kept.txt"]')).toBeTruthy();
    });
    const committedCalls = onChange.mock.calls.length;

    await pickFile(container, new File(['xx'], 'in-flight.bin', { type: 'text/plain' }));
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Cancel in-flight.bin"]')).toBeTruthy();
    });

    await act(async () => {
      const cancel = getEl(container, '[aria-label="Cancel in-flight.bin"]');
      fireEvent.click(cancel);
    });

    expect(container.querySelector('[aria-label="Cancel in-flight.bin"]')).toBeNull();
    expect(container.querySelector('[data-file-upload="progress"]')).toBeNull();
    expect(container.querySelector('[aria-label="Remove kept.txt"]')).toBeTruthy();
    expect(container.textContent).toContain('kept.txt');
    expect(container.textContent).not.toContain('in-flight.bin');
    expect(onChange).toHaveBeenCalledTimes(committedCalls);
    hold(null);
  });
});
