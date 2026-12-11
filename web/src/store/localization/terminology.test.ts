import fs from 'fs';
import path from 'path';

const xliffPath = path.resolve(
  __dirname,
  '../../../../localization/TranscriberAdmin-en-1.2.xliff'
);

const englishSources = (): string[] => {
  const xliff = fs.readFileSync(xliffPath, 'utf8');
  return Array.from(xliff.matchAll(/<source>([\s\S]*?)<\/source>/g), (m) =>
    m[1].trim()
  );
};

describe('English UI terminology', () => {
  it('has English sources to check', () => {
    expect(englishSources().length).toBeGreaterThan(0);
  });

  // TT-7737: users don't know "URI"; the UI says "URL" everywhere.
  it('uses URL, never URI', () => {
    const withUri = englishSources().filter((s) => /\bURIs?\b/i.test(s));
    expect(withUri).toEqual([]);
  });
});
