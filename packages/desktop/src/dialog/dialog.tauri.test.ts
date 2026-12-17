import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dialog } from './index.tauri';

interface DialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: { name: string; extensions: string[] }[];
  multiple?: boolean;
  directory?: boolean;
  kind?: string;
  okLabel?: string;
  cancelLabel?: string;
}

const tauri = vi.hoisted(() => ({
  open: vi.fn<(options: DialogOptions) => Promise<string | string[] | null>>(),
  save: vi.fn<(options: DialogOptions) => Promise<string | null>>(),
  message: vi.fn<(message: string, options: DialogOptions) => Promise<void>>(),
  ask: vi.fn<(message: string, options: DialogOptions) => Promise<boolean>>(),
  confirm: vi.fn<(message: string, options: DialogOptions) => Promise<boolean>>(),
}));

vi.mock(import('@tauri-apps/plugin-dialog'), () => tauri as never);

describe('dialog tauri adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('forwards open options and returns the selection', async () => {
    tauri.open.mockResolvedValue(['/a', '/b']);
    const options = {
      title: 'Pick',
      defaultPath: '/home',
      filters: [{ name: 'Img', extensions: ['png'] }],
      multiple: true,
      directory: false,
    };

    await expect(dialog.open(options)).resolves.toStrictEqual(['/a', '/b']);
    expect(tauri.open).toHaveBeenCalledWith(options);
  });

  it('opens with no options when none are given', async () => {
    tauri.open.mockResolvedValue(null);

    await expect(dialog.open()).resolves.toBeNull();
    // toHaveBeenCalledWith ignores keys whose value is undefined, so {} means "every option unset".
    expect(tauri.open).toHaveBeenCalledWith({});
  });

  it('forwards save options', async () => {
    tauri.save.mockResolvedValue('/out.txt');

    await expect(dialog.save({ title: 'Save', defaultPath: '/out.txt' })).resolves.toBe('/out.txt');
    expect(tauri.save).toHaveBeenCalledWith({ title: 'Save', defaultPath: '/out.txt' });

    await dialog.save();
    expect(tauri.save).toHaveBeenLastCalledWith({});
  });

  it('forwards message options', async () => {
    tauri.message.mockResolvedValue();

    await dialog.message('Hi', { title: 'T', kind: 'info', okLabel: 'Fine' });
    expect(tauri.message).toHaveBeenCalledWith('Hi', { title: 'T', kind: 'info', okLabel: 'Fine' });

    await dialog.message('Hi');
    expect(tauri.message).toHaveBeenLastCalledWith('Hi', {});
  });

  it.each(['ask', 'confirm'] as const)('%s forwards its options and returns the answer', async (method) => {
    tauri[method].mockResolvedValue(true);
    const options = { title: 'T', kind: 'warning', okLabel: 'Yes', cancelLabel: 'No' } as const;

    await expect(dialog[method]('Sure?', options)).resolves.toBe(true);
    expect(tauri[method]).toHaveBeenCalledWith('Sure?', options);

    await dialog[method]('Sure?');
    expect(tauri[method]).toHaveBeenLastCalledWith('Sure?', {});
  });

  it('has no native prompt', async () => {
    await expect(dialog.prompt('Name?')).resolves.toBeNull();
  });
});
