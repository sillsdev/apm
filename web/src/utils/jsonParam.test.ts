import { jsonParam } from './jsonParam';

describe('jsonParam', () => {
  it('is undefined without params or the label', () => {
    expect(jsonParam('book', undefined)).toBeUndefined();
    expect(jsonParam('book', '')).toBeUndefined();
    expect(jsonParam('book', '{"other":1}')).toBeUndefined();
  });

  it('reads a value stored as JSON', () => {
    expect(jsonParam('list', '{"list":[{"id":"BSB"}]}')).toEqual([
      { id: 'BSB' },
    ]);
  });

  it('reads a value stored as a JSON string, once or twice encoded', () => {
    const once = JSON.stringify([1, 2]);
    expect(jsonParam('list', JSON.stringify({ list: once }))).toEqual([1, 2]);
    expect(
      jsonParam('list', JSON.stringify({ list: JSON.stringify(once) }))
    ).toEqual([1, 2]);
  });

  it('keeps an empty string', () => {
    expect(jsonParam('book', '{"book":""}')).toBe('');
  });
});
