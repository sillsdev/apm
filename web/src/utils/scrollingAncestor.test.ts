import { scrollingAncestor } from './scrollingAncestor';

const nest = (...overflows: string[]) => {
  const elements = overflows.map((overflowY) => {
    const el = document.createElement('div');
    el.style.overflowY = overflowY;
    return el;
  });
  elements.reduce((parent, child) => {
    parent.appendChild(child);
    return child;
  });
  document.body.appendChild(elements[0]);
  return elements;
};

describe('scrollingAncestor', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns undefined for an element with no parent', () => {
    expect(scrollingAncestor(document.createElement('div'))).toBeUndefined();
  });

  it('returns undefined when no ancestor scrolls', () => {
    const [, , leaf] = nest('visible', 'hidden', 'visible');
    expect(scrollingAncestor(leaf)).toBeUndefined();
  });

  it.each(['auto', 'scroll'])(
    'finds an ancestor with overflow-y %s',
    (overflowY) => {
      const [pane, , leaf] = nest(overflowY, 'visible', 'visible');
      expect(scrollingAncestor(leaf)).toBe(pane);
    }
  );

  it('returns the nearest of several scrolling ancestors', () => {
    const [, inner, leaf] = nest('auto', 'scroll', 'visible');
    expect(scrollingAncestor(leaf)).toBe(inner);
  });

  it('ignores the element itself', () => {
    const [leaf] = nest('auto');
    expect(scrollingAncestor(leaf)).toBeUndefined();
  });
});
