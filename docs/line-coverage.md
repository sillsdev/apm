# Line Coverage

Yes. SonarQube accepts multiple LCOV files and merges them per file and line, so a line counts as covered if either Jest or Cypress hit it.

## 1. Produce an LCOV report from Cypress

Cypress doesn't generate coverage on its own. You instrument the app and use the `@cypress/code-coverage` plugin.

```powershell
npm i -D @cypress/code-coverage babel-plugin-istanbul nyc
```

- Instrument the app build with `babel-plugin-istanbul` (or the equivalent for Vite, webpack or Next).
- Register the plugin in `cypress.config.js`, calling `require('@cypress/code-coverage/task')(on, config)` in `setupNodeEvents`.
- Import `@cypress/code-coverage/support` in the support file.
- After a run it writes `coverage/lcov.info`. Configure `nyc` (`.nycrc`) to write to a different directory, for example `coverage-cypress/`, so it doesn't overwrite Jest's output.

## 2. Point SonarQube at both reports

In `sonar-project.properties`, use a comma-separated list:

```properties
sonar.javascript.lcov.reportPaths=coverage/lcov.info,coverage-cypress/lcov.info
```

For TypeScript projects, the same property is used. Some older setups use `sonar.typescript.lcov.reportPaths`, but `sonar.javascript.lcov.reportPaths` covers both in current versions.

## 3. Common pitfalls

- **Path mismatches.** The `SF:` lines in each LCOV file must resolve to the same source files relative to the project root. Cypress reports sometimes contain bundler-style paths such as `webpack://` or `../src/...`. If Sonar shows 0% for Cypress, open the file and check that these paths look like `src/foo.ts`. You may need to rewrite them with `sed` or a small script.
- **Source maps.** Instrument the original sources, not the bundled output, or the line numbers won't line up.
- **Run order.** Both test suites must finish before the Sonar scan, and CI must keep both coverage artifacts (for example, with a shared workspace or artifact upload between jobs).
- **Alternative: merge first.** If you'd rather give Sonar one file, merge the raw Istanbul JSON with `nyc merge` and then run `nyc report --reporter=lcov`. Passing two LCOV files is simpler and works fine.
- **Exclusions.** Keep `sonar.coverage.exclusions` and `sonar.exclusions` consistent so test files and config aren't counted.

## Implementation

If you share your `sonar-project.properties`, `cypress.config`, and a few `SF:` lines from each LCOV file, I can check that the paths line up.

`npm run cy:run-ct` now writes Cypress component-test coverage to `web/coverage-cy/lcov.info`, and SonarQube reads it next to Jest's `web/coverage/lcov.info`. Sonar merges the two per line, so a line counts as covered if either suite runs it.

I tested it on two specs (OrgHead and RecordButton; all 45 tests passed). It wrote a report covering 608 files. The file paths look the same as Jest's (`src\control\RecordButton.tsx`), and the line numbers point to the right lines in the original source (13, 14, 35, 53… in both reports). No spec, mock or `cypress/` files are counted. I haven't run the full suite.

**How it works**

- I didn't use `@cypress/code-coverage`, the plugin `docs/line-coverage.md` suggests. It requires webpack, babel-loader and `@babel/preset-env`. Instead, `vite-plugin-istanbul` instruments `src/**` in the component-test dev server.
- [cypress/support/component.tsx](web/cypress/support/component.tsx): after each spec, it sends that spec's coverage data to Cypress's node process.
- [cypress/support/coverage.ts](web/cypress/support/coverage.ts) (new): combines the data from every spec and maps it back to the original `.ts`/`.tsx` lines. At the end of the run it writes `lcov.info`, `coverage-final.json` and a summary to the terminal.
- [cypress/config/local.config.ts](web/cypress/config/local.config.ts): registers the collector and adds the plugin. The plugin is loaded with a dynamic `import()` because it only ships as an ES module and this config loads as CommonJS.
- [web/.nycrc](web/.nycrc): already existed but wasn't used. It now sets which files count. I fixed the `extension` entries, which were missing their dots, and excluded `__mocks__` and `*.test.ts`.

**Other changes**

- [sonar-project.properties](sonar-project.properties): `reportPaths` now lists `web/coverage/lcov.info,web/coverage-cy/lcov.info`.
- `web/coverage-cy` is added to `web/.gitignore` and to the root `clean` script.
- New dev dependencies: `vite-plugin-istanbul`, the `istanbul-lib-*` and `istanbul-reports` packages, and their `@types`.
- The type check passes.

**Things to know**

- Coverage is on for every component-test run, including `cy:open-ct`. To turn it off, set `CY_COVERAGE=false`.
- Each `cypress run` starts by deleting `coverage-cy`, so the report only reflects the last run. Run the full `cy:run-ct` before scanning, not just the smoke specs.
- Instrumenting the code will make the suite somewhat slower.

Nothing is committed. `cypress/config/ct-optimize-deps.json` was already modified before I started, and I left it alone.
