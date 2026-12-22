/** Height of the header of the table that contains the element; 0 when there is none. */
export const tableHeaderHeight = (el: HTMLElement): number =>
  el.closest('table')?.querySelector('thead')?.offsetHeight ?? 0;
