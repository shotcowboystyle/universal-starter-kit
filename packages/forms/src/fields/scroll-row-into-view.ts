/** Scrolls `container` just enough that `item` is fully visible (measured, not estimated). */
export const scrollRowIntoView = (container: HTMLElement, item: { getBoundingClientRect: () => DOMRect }) => {
  const containerRect = container.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  if (itemRect.bottom > containerRect.bottom) {
    container.scrollTop += itemRect.bottom - containerRect.bottom;
  } else if (itemRect.top < containerRect.top) {
    container.scrollTop -= containerRect.top - itemRect.top;
  }
};
