import { IssueSeverity } from '../issue';
import { validateConfig } from '../validate';

describe(validateConfig, () => {
  it('accepts a googlePlay config keyed by valid Play locales', () => {
    const issues = validateConfig({
      configVersion: 0,
      googlePlay: {
        info: {
          'en-US': { title: 'Hello' },
          'es-419': { title: 'Hola' },
          'iw-IL': { title: 'שלום' },
        },
      },
    });
    expect(issues).toEqual([]);
  });

  it('rejects a locale key that is not a Google Play code', () => {
    // "iw" is the CLDR-ish form; Google Play only accepts the exact "iw-IL".
    const issues = validateConfig({
      configVersion: 0,
      googlePlay: { info: { iw: { title: 'שלום' } } },
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every(issue => issue.severity === IssueSeverity.error)).toBe(true);
  });

  it('rejects an unknown locale key', () => {
    const issues = validateConfig({
      configVersion: 0,
      googlePlay: { info: { 'xx-YY': { title: 'Nope' } } },
    });
    expect(issues.length).toBeGreaterThan(0);
  });

  it('flags an over-limit title as a warning, not a schema error', () => {
    const issues = validateConfig({
      configVersion: 0,
      googlePlay: { info: { 'en-US': { title: 'x'.repeat(31) } } },
    });

    const lengthIssues = issues.filter(issue => issue.id === 'googlePlay.listing.length');
    expect(lengthIssues).toHaveLength(1);
    expect(lengthIssues[0].severity).toBe(IssueSeverity.warn);
    expect(lengthIssues[0].path).toEqual(['googlePlay', 'info', 'en-US', 'title']);

    // The over-length title must not also trip a hard JSON-schema error (no schema maxLength).
    expect(issues.some(issue => issue.id.startsWith('json-schema.'))).toBe(false);
  });
});
