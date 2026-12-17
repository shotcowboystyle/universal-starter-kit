/**
 * Extension that intercepts paste events containing markdown-formatted plain
 * text and converts it to HTML before insertion. If the clipboard already
 * contains HTML (e.g. from a web page), the default paste behavior is used.
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { marked } from 'marked';

const MARKDOWN_PATTERN = /(?:^#{1,6}\s|^\*\s|^-\s|^\d+\.\s|```|^\[.+\]\(.+\)|^\*\*|^>\s)/mu;

const looksLikeMarkdown = (text: string): boolean => MARKDOWN_PATTERN.test(text);

/**
 * The plain text of a paste worth converting, or null to leave the paste to
 * the default handler: no clipboard, rich HTML already present, or text that
 * does not look like markdown.
 */
const pastedMarkdown = (clipboardData: DataTransfer | null): string | null => {
  if (!clipboardData || clipboardData.types.includes('text/html')) {
    return null;
  }
  const text = clipboardData.getData('text/plain');
  return text && looksLikeMarkdown(text) ? text : null;
};

export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',

  addProseMirrorPlugins() {
    const { editor } = this;

    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          handlePaste(_view, event) {
            const text = pastedMarkdown(event.clipboardData);
            if (text === null) {
              return false;
            }

            event.preventDefault();

            const html = marked.parse(text, { async: false });
            editor.commands.insertContent(html, {
              parseOptions: { preserveWhitespace: false },
            });

            return true;
          },
        },
      }),
    ];
  },
});
