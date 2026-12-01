import * as fs from 'fs';
import * as path from 'path';
import libCoverage from 'istanbul-lib-coverage';
import libReport from 'istanbul-lib-report';
import reports from 'istanbul-reports';
import libSourceMaps from 'istanbul-lib-source-maps';

/**
 * Component-test code coverage, merged with Jest's in SonarQube.
 *
 * vite-plugin-istanbul instruments `src/**` in the CT dev server (see
 * cypress/config/local.config.ts), so each spec's window carries a
 * `__coverage__` object. The support file sends it here once per spec
 * (`coverage:merge`); after the run we remap it through the inline source maps
 * back to the original .ts/.tsx lines and write `coverage-cy/lcov.info`.
 *
 * We do not use @cypress/code-coverage: it hard-depends on webpack and
 * babel-loader, and this is all it would do for a Vite CT setup.
 *
 * Set `CY_COVERAGE=false` to skip instrumentation and reporting.
 */
export const coverageEnabled = process.env.CY_COVERAGE !== 'false';

const webRoot = path.resolve(__dirname, '..', '..');
const reportDir = path.join(webRoot, 'coverage-cy');

export default function coverage(on: Cypress.PluginEvents) {
  let coverageMap = libCoverage.createCoverageMap({});

  on('task', {
    'coverage:merge'(data: libCoverage.CoverageMapData | null) {
      if (coverageEnabled && data) coverageMap.merge(data);
      return null;
    },
  });

  if (!coverageEnabled) return;

  on('before:run', () => {
    coverageMap = libCoverage.createCoverageMap({});
    fs.rmSync(reportDir, { recursive: true, force: true });
  });

  on('after:run', async () => {
    if (coverageMap.files().length === 0) return;
    const remapped = await libSourceMaps
      .createSourceMapStore()
      .transformCoverage(coverageMap);
    // Match Jest's output: paths relative to web/, so both LCOV files name the
    // same source files for Sonar.
    const context = libReport.createContext({
      dir: reportDir,
      coverageMap: remapped,
      defaultSummarizer: 'nested',
    });
    for (const name of ['lcovonly', 'json', 'text-summary'] as const) {
      reports.create(name, { projectRoot: webRoot }).execute(context);
    }
    console.log(`Cypress coverage written to ${reportDir}`);
  });
}
