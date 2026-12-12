/** The nearest ancestor that scrolls vertically, if any. */
export const scrollingAncestor = (el: HTMLElement): HTMLElement | undefined => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return undefined;
};
