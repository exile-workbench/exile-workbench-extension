// The WXT build of the Exile Workbench browser extension (S32 R1, R2, R4, ADR-0010): no browser is ever opened by a WXT command, imports are explicit, the manifest holds exactly R2's members and the key from contracts.
import { EXTENSION_KEY } from '@exile-workbench/contracts/browser-ext';
import { defineConfig, type Wxt } from 'wxt';
import product from '../../package.json' with { type: 'json' };
import { runGameData } from './build/game-data/run.ts';
import { TRADE_SITE_ORIGIN } from './src/worker/family.ts';
import { TRADE_API_URLS } from './src/worker/tap.ts';

// S33 R20: the bundled game data is written into public/data/ before WXT collects the public files, on every build
// (the package script and the e2e setup alike); a missing or changed input fails the build.
const writeGameData = async (wxt: Wxt): Promise<void> => {
  await runGameData({
    appRoot: wxt.config.root,
    publicDir: wxt.config.publicDir,
    log: (line) => {
      wxt.logger.info(line);
    },
  });
};

export default defineConfig({
  srcDir: 'src',
  imports: false,
  webExt: { disabled: true },
  hooks: { 'build:before': writeGameData },
  manifest: {
    name: 'Exile Workbench',
    // S38 R4: the product's one version, the root package.json's.
    version: product.version,
    minimum_chrome_version: '120',
    key: EXTENSION_KEY,
    permissions: ['storage', 'webRequest'],
    host_permissions: [
      ...TRADE_API_URLS,
      `${TRADE_SITE_ORIGIN}/trade/*`,
      `${TRADE_SITE_ORIGIN}/trade2/*`,
      // S33 R19: the pobb.in build pages and their /raw PoB code (fetched by the worker on a click only).
      'https://pobb.in/*',
      'http://127.0.0.1/*',
    ],
    // The Hub's pages on either loopback name, every port (A-S32-2, probe-findings.md).
    externally_connectable: { matches: ['http://127.0.0.1/*', 'http://localhost/*'] },
  },
});
