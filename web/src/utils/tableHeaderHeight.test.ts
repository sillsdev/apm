import { tableHeaderHeight } from './tableHeaderHeight';

describe('tableHeaderHeight', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const giveHeaderHeight = (height: number) =>
    jest
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === 'THEAD' ? height : 0;
      });

  const cellIn = (html: string) => {
    document.body.innerHTML = html;
    return document.getElementById('cell') as HTMLElement;
  };

  it('is 0 outside a table', () => {
    giveHeaderHeight(56);
    expect(tableHeaderHeight(cellIn('<div id="cell"></div>'))).toBe(0);
  });

  it('is 0 for a table with no header', () => {
    giveHeaderHeight(56);
    expect(
      tableHeaderHeight(
        cellIn('<table><tbody><tr><td id="cell"></td></tr></tbody></table>')
      )
    ).toBe(0);
  });

  it("is the height of the containing table's header", () => {
    giveHeaderHeight(56);
    expect(
      tableHeaderHeight(
        cellIn(
          '<table><thead><tr><th></th></tr></thead><tbody><tr><td id="cell"></td></tr></tbody></table>'
        )
      )
    ).toBe(56);
  });
});
