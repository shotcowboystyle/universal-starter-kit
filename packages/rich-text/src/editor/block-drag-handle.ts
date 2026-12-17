/**
 * Universal block drag handle extension.
 * Shows a grip icon to the left of the hovered top-level block.
 * Dragging from the handle moves the entire block.
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

const HANDLE_WIDTH = 20;
const SVG_NS = 'http://www.w3.org/2000/svg';
const GRIP_DOTS: [number, number][] = [
  [4, 3],
  [10, 3],
  [4, 7],
  [10, 7],
  [4, 11],
  [10, 11],
];

const createGripIcon = (): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('opacity', '0.35');
  for (const [cx, cy] of GRIP_DOTS) {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', String(cx));
    circle.setAttribute('cy', String(cy));
    circle.setAttribute('r', '1.2');
    svg.append(circle);
  }
  return svg;
};

const createHandleElement = (): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = 'block-drag-handle';
  el.draggable = true;
  el.append(createGripIcon());
  Object.assign(el.style, {
    position: 'absolute',
    width: `${HANDLE_WIDTH}px`,
    height: `${HANDLE_WIDTH}px`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'grab',
    borderRadius: '4px',
    opacity: '0',
    // decorative fade lives in editorStyles CSS, driven by the motion knob
    // (animation none silences it); direct drag stays instant either way
    zIndex: '10',
    userSelect: 'none',
  });
  return el;
};

const hideHandle = (handle: HTMLElement): void => {
  handle.style.opacity = '0';
};

/** Top-level block containing document position `pos`, or null when `pos` is not inside one. */
const topLevelBlockPos = (view: EditorView, pos: number): number | null => {
  const $pos = view.state.doc.resolve(pos);
  if ($pos.depth === 0) {
    return null;
  }
  const topLevelPos = $pos.before(1);
  return view.state.doc.nodeAt(topLevelPos) ? topLevelPos : null;
};

/** The top-level block under the pointer, or null when the pointer is outside the editor or between blocks. */
const hoveredBlockPos = (view: EditorView, event: MouseEvent): number | null => {
  if (!(event.target instanceof Node) || !view.dom.contains(event.target)) {
    return null;
  }
  const pos = view.posAtCoords({ left: event.clientX, top: event.clientY });
  return pos ? topLevelBlockPos(view, pos.pos) : null;
};

/** Parks `handle` beside the block's DOM node, or hides it when there is nothing to park beside. */
const placeHandle = (handle: HTMLElement, container: HTMLElement | null, blockDom: Node | null): void => {
  if (!(blockDom instanceof Element) || !container) {
    hideHandle(handle);
    return;
  }
  const editorRect = container.getBoundingClientRect();
  const blockRect = blockDom.getBoundingClientRect();

  handle.style.left = `${blockRect.left - editorRect.left - HANDLE_WIDTH - 2}px`;
  handle.style.top = `${blockRect.top - editorRect.top + 2}px`;
  handle.style.opacity = '1';
};

/** Selects the block at `pos` and hands it to ProseMirror as the thing being dragged. */
const startBlockDrag = (view: EditorView, pos: number, event: DragEvent): void => {
  if (!view.state.doc.nodeAt(pos)) {
    return;
  }

  const sel = NodeSelection.create(view.state.doc, pos);
  view.dispatch(view.state.tr.setSelection(sel));

  view.dragging = {
    slice: sel.content(),
    move: true,
  };

  const dragImage = view.nodeDOM(pos);
  if (dragImage instanceof Element) {
    event.dataTransfer?.setDragImage(dragImage, 0, 0);
  }
};

export const BlockDragHandle = Extension.create({
  name: 'blockDragHandle',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blockDragHandle'),

        view(editorView) {
          const handle = createHandleElement();
          let currentBlockPos: number | null = null;
          const container = editorView.dom.parentElement;
          if (container) {
            container.append(handle);
            container.style.position = 'relative';
          }

          const onMouseMove = (event: MouseEvent) => {
            currentBlockPos = hoveredBlockPos(editorView, event);
            placeHandle(handle, container, currentBlockPos === null ? null : editorView.nodeDOM(currentBlockPos));
          };

          const onMouseLeave = () => {
            hideHandle(handle);
            currentBlockPos = null;
          };

          const onDragStart = (event: DragEvent) => {
            if (currentBlockPos !== null) {
              startBlockDrag(editorView, currentBlockPos, event);
            }
          };

          handle.addEventListener('dragstart', onDragStart);
          editorView.dom.addEventListener('mousemove', onMouseMove);
          editorView.dom.addEventListener('mouseleave', onMouseLeave);

          return {
            destroy() {
              handle.remove();
              editorView.dom.removeEventListener('mousemove', onMouseMove);
              editorView.dom.removeEventListener('mouseleave', onMouseLeave);
            },
          };
        },
      }),
    ];
  },
});
