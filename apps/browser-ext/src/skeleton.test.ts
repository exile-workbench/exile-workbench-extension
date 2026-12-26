// @layer unit. S32 R1, R5, AC2: the extension package's own files read as data through Vite's raw imports: its dependencies, its source imports, its WXT config and its ignore lines.
import { describe, expect, it } from 'vitest';
import ignoreText from '../.gitignore?raw';
import packageText from '../package.json?raw';
import configText from '../wxt.config.ts?raw';

// Every non-test source file of the package, as text.
const SOURCES = import.meta.glob<string>(['./**/*.ts', '!./**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

// The specifier of every static import and export-from of a Prettier-formatted file (single quotes).
const specifiers = (text: string): readonly string[] =>
  [...text.matchAll(/ from '([^']+)';$/gmu)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));

// The contracts package and its subpath exports (the browser-ext family is one).
const ALLOWED = /^(?:@exile-workbench\/contracts(?:\/[\w-]+)?|wxt(?:\/.*)?|\.{1,2}\/.*)$/u;

describe('browser-ext skeleton', () => {
  it('the package imports only @exile-workbench/contracts and wxt, wxt.config.ts holds webExt disabled true, and .output and .wxt are ignored', () => {
    // The runtime dependency block, as written: one entry per line.
    const dependencies = /"dependencies": \{([^}]*)\}/u
      .exec(packageText)?.[1]
      ?.split(',')
      .map((line) => line.trim());
    const imports = Object.entries(SOURCES).flatMap(([file, text]) =>
      specifiers(text).map((spec) => ({ file, spec })),
    );
    const ignored = ignoreText.split(/\r?\n/u).map((line) => line.trim());

    expect(dependencies).toEqual(['"@exile-workbench/contracts": "workspace:*"']);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter(({ spec }) => !ALLOWED.test(spec))).toEqual([]);
    expect(configText).toContain('webExt: { disabled: true }');
    expect(ignored).toEqual(expect.arrayContaining(['.output/', '.wxt/']));
  });

  it('the manifest shows the one version of the program, the root package.json (S38 R4)', () => {
    expect(configText).toContain("import product from '../../package.json' with { type: 'json' };");
    expect(configText).toContain('version: product.version,');
  });

  it('the daemon token header is named in one source file, the daemon client: no other file builds a daemon request (S32 R8: a 401 there removes the pairing)', () => {
    const naming = Object.entries(SOURCES)
      // HTTP header names are case-insensitive: 'X-Apt-Token' builds the same request.
      .filter(([, text]) => /x-apt-token/iu.test(text))
      .map(([file]) => file);

    expect(naming).toEqual(['./worker/daemon-client.ts']);
  });
});
