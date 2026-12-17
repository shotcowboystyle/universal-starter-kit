const zeroWidthSpace = '\u200B';

const parsePx = (value: string): number =>
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- computed styles carry a `px` suffix that Number() would reject
  Number.parseFloat(value);

const resolveCaretLineHeight = (lineHeight: string, fontSize: string): number => {
  const parsedLineHeight = parsePx(lineHeight);
  if (Number.isFinite(parsedLineHeight)) {
    return parsedLineHeight;
  }
  const parsedFontSize = parsePx(fontSize);
  return Number.isFinite(parsedFontSize) ? parsedFontSize * 1.2 : 18;
};

/** Measure the caret rect by mirroring the textarea text into an offscreen div. */
export const measureCaretRect = (textAreaElement: HTMLTextAreaElement, text: string, caret: number): DOMRect => {
  const style = window.getComputedStyle(textAreaElement);
  const textAreaRect = textAreaElement.getBoundingClientRect();
  const mirror = document.createElement('div');
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'anywhere';
  mirror.style.left = '-9999px';
  mirror.style.top = '0';
  mirror.style.width = `${textAreaElement.clientWidth}px`;
  mirror.style.fontFamily = style.fontFamily;
  mirror.style.fontSize = style.fontSize;
  mirror.style.fontWeight = style.fontWeight;
  mirror.style.fontStyle = style.fontStyle;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.lineHeight = style.lineHeight;
  mirror.style.textTransform = style.textTransform;
  mirror.style.textIndent = style.textIndent;
  mirror.style.tabSize = style.tabSize;
  mirror.style.padding = style.padding;
  mirror.style.border = style.border;
  mirror.style.boxSizing = style.boxSizing;
  mirror.textContent = text.slice(0, caret);

  const marker = document.createElement('span');
  marker.textContent = text[caret] || zeroWidthSpace;
  mirror.append(marker);
  document.body.append(mirror);

  try {
    const markerRect = marker.getBoundingClientRect();
    const mirrorRect = mirror.getBoundingClientRect();
    const lineHeight = resolveCaretLineHeight(style.lineHeight, style.fontSize);
    const relLeft = markerRect.left - mirrorRect.left - textAreaElement.scrollLeft;
    const relTop = markerRect.top - mirrorRect.top - textAreaElement.scrollTop;
    return DOMRect.fromRect({
      x: textAreaRect.left + relLeft,
      y: textAreaRect.top + relTop,
      width: 1,
      height: lineHeight,
    });
  } finally {
    mirror.remove();
  }
};

/** What a TextArea ref may hold: the DOM node, or a wrapper exposing it. */
export type TextAreaHandle =
  | HTMLElement
  | { focus?: () => void; textarea?: HTMLTextAreaElement; _textarea?: HTMLTextAreaElement };

/** The DOM <textarea> behind a TextArea ref on web; null on native or before mount. */
export const findTextArea = (handle: TextAreaHandle | null): HTMLTextAreaElement | null => {
  if (handle === null || typeof document === 'undefined') {
    return null;
  }
  const candidates = [
    handle,
    'textarea' in handle ? handle.textarea : undefined,
    '_textarea' in handle ? handle._textarea : undefined,
    handle instanceof HTMLElement ? handle.querySelector('textarea') : undefined,
  ];
  return candidates.find((candidate) => candidate instanceof HTMLTextAreaElement) ?? null;
};
