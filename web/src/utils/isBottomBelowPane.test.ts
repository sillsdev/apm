import { isBottomBelowPane } from './isBottomBelowPane';

const rect = (el: Element, bottom: number) =>
  jest
    .spyOn(el, 'getBoundingClientRect')
    .mockReturnValue({ top: 0, bottom } as DOMRect);

describe('isBottomBelowPane', () => {
  const innerHeight = window.innerHeight;

  beforeEach(() => {
    window.innerHeight = 800;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    window.innerHeight = innerHeight;
    document.body.innerHTML = '';
  });

  const inPane = (paneBottom: number, elBottom: number) => {
    const pane = document.createElement('div');
    pane.style.overflowY = 'auto';
    const el = document.createElement('div');
    pane.appendChild(el);
    document.body.appendChild(pane);
    rect(pane, paneBottom);
    rect(el, elBottom);
    return el;
  };

  it('is false when the bottom is exactly at the pane bottom', () => {
    expect(isBottomBelowPane(inPane(650, 650))).toBe(false);
  });

  it('is true when the bottom is one pixel below the pane bottom', () => {
    expect(isBottomBelowPane(inPane(650, 651))).toBe(true);
  });

  it('clamps to the window when the pane runs past it', () => {
    expect(isBottomBelowPane(inPane(1000, 801))).toBe(true);
    expect(isBottomBelowPane(inPane(1000, 800))).toBe(false);
  });

  it('uses the window when there is no scrolling pane', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    rect(el, 800);
    expect(isBottomBelowPane(el)).toBe(false);
    rect(el, 801);
    expect(isBottomBelowPane(el)).toBe(true);
  });
});
