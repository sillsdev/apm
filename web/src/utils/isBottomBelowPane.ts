import { scrollingAncestor } from './scrollingAncestor';

/** Whether the element's bottom is below what its scrolling pane (or the window) shows. */
export const isBottomBelowPane = (el: HTMLElement): boolean => {
  const pane = scrollingAncestor(el);
  const visibleBottom = Math.min(
    pane?.getBoundingClientRect().bottom ?? window.innerHeight,
    window.innerHeight
  );
  return el.getBoundingClientRect().bottom > visibleBottom;
};
