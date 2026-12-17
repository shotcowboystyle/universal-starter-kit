/**
 * Markdown paste conversion against a headless Tiptap editor.
 */

import { Editor } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';
import { describe, expect, it, vi } from 'vitest';

import { MarkdownPaste } from './markdown-paste';

const createEditor = () =>
  new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, MarkdownPaste],
    content: '<p></p>',
  });

const paste = (editor: Editor, clipboardData: Partial<DataTransfer> | null) => {
  const preventDefault = vi.fn<() => void>();
  // SAFETY: the plugin reads only clipboardData and preventDefault
  const event = { clipboardData, preventDefault } as unknown as ClipboardEvent;
  const handled = !!editor.view.someProp('handlePaste', (fn) => fn(editor.view, event, Slice.empty));
  return { handled, preventDefault };
};

const textClipboard = (text: string, types: string[] = ['text/plain']) =>
  // SAFETY: only `types` and `getData` are read
  ({ types, getData: (type: string) => (type === 'text/plain' ? text : '') }) as unknown as DataTransfer;

describe('MarkdownPaste extension', () => {
  it('converts pasted markdown into rich content', () => {
    const editor = createEditor();
    const { handled, preventDefault } = paste(editor, textClipboard('# Title\n\n- one\n- two'));

    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalledWith();
    expect(editor.getHTML()).toContain('<h1>Title</h1>');
    expect(editor.getHTML()).toContain('<li>');
    editor.destroy();
  });

  it('leaves a paste without clipboard data to the default handler', () => {
    const editor = createEditor();
    expect(paste(editor, null).handled).toBe(false);
    editor.destroy();
  });

  it('leaves a paste that already carries HTML to the default handler', () => {
    const editor = createEditor();
    const { handled, preventDefault } = paste(editor, textClipboard('# Title', ['text/plain', 'text/html']));

    expect(handled).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('leaves plain prose and empty text alone', () => {
    const editor = createEditor();
    expect(paste(editor, textClipboard('just a sentence')).handled).toBe(false);
    expect(paste(editor, textClipboard('')).handled).toBe(false);
    editor.destroy();
  });
});
