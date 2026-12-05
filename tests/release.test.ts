import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error -- plain ESM tool without type declarations
import * as release from '../tools/release/release.mjs';

type Tags = Record<string, string>;
type Result = { version: string; isRelease: boolean; isHead: boolean; isNewest: boolean };
const { classify, changelogSection, compareVersions, manifestVersion } = release as {
  classify: (input: {
    sha: string;
    version: string | null;
    parentVersion: string | null;
    tags: Tags;
    headSha: string;
  }) => Result;
  changelogSection: (changelog: string, version: string) => string | null;
  compareVersions: (a: string, b: string) => number;
  manifestVersion: (text: string | null) => string | null;
};

test('manifestVersion: empty or missing manifest has no version', () => {
  assert.equal(manifestVersion(null), null);
  assert.equal(manifestVersion('{}'), null);
  assert.equal(manifestVersion('not json'), null);
  assert.equal(manifestVersion('{".": "1.0.0"}'), '1.0.0');
});

test('compareVersions orders semver numerically', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('1.2.0', '2.0.0') < 0);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
});

test('full sequence: setup → release PR → first publication → ordinary commit → 1.0.1', () => {
  // The setup PR adds an empty manifest: not a release.
  const setup = classify({ sha: 'a', version: null, parentVersion: null, tags: {}, headSha: 'a' });
  assert.deepEqual(setup, { version: '', isRelease: false, isHead: true, isNewest: false });

  // Merging the 1.0.0 release PR: first publication, no tags yet.
  const first = classify({
    sha: 'b',
    version: '1.0.0',
    parentVersion: null,
    tags: {},
    headSha: 'b',
  });
  assert.deepEqual(first, { version: '1.0.0', isRelease: true, isHead: true, isNewest: true });

  // Retry of that run once the tag exists on the same commit.
  const retry = classify({
    sha: 'b',
    version: '1.0.0',
    parentVersion: null,
    tags: { 'v1.0.0': 'b' },
    headSha: 'b',
  });
  assert.equal(retry.isRelease, true);

  // First ordinary commit after the release: same version, tag on an earlier commit. No failure.
  const ordinary = classify({
    sha: 'c',
    version: '1.0.0',
    parentVersion: '1.0.0',
    tags: { 'v1.0.0': 'b' },
    headSha: 'c',
  });
  assert.deepEqual(ordinary, { version: '1.0.0', isRelease: false, isHead: true, isNewest: true });

  // First publication of 1.0.1 with only v1.0.0 present: it is the newest version.
  const next = classify({
    sha: 'd',
    version: '1.0.1',
    parentVersion: '1.0.0',
    tags: { 'v1.0.0': 'b' },
    headSha: 'd',
  });
  assert.deepEqual(next, { version: '1.0.1', isRelease: true, isHead: true, isNewest: true });
});

test('a late or retried old release does not move mutable aliases', () => {
  const late = classify({
    sha: 'b',
    version: '1.0.0',
    parentVersion: '0.9.0',
    tags: { 'v1.0.0': 'b', 'v1.0.1': 'd' },
    headSha: 'e',
  });
  assert.deepEqual(late, { version: '1.0.0', isRelease: true, isHead: false, isNewest: false });
});

test('a changed version whose tag points to another commit fails', () => {
  assert.throws(
    () =>
      classify({
        sha: 'x',
        version: '1.0.0',
        parentVersion: '0.9.0',
        tags: { 'v1.0.0': 'b' },
        headSha: 'x',
      }),
    /v1\.0\.0 ya existe/,
  );
});

test('changelogSection reads release-please headings', () => {
  const changelog = [
    '# Changelog',
    '',
    '## [1.0.1](https://github.com/o/r/compare/v1.0.0...v1.0.1) (2026-12-10)',
    '',
    '### Bug Fixes',
    '',
    '* fix a thing',
    '',
    '## 1.0.0 (2026-12-04)',
    '',
    '### Features',
    '',
    '* first',
  ].join('\n');
  assert.equal(changelogSection(changelog, '1.0.1'), '### Bug Fixes\n\n* fix a thing');
  assert.equal(changelogSection(changelog, '1.0.0'), '### Features\n\n* first');
  assert.equal(changelogSection(changelog, '1.0.10'), null);
});
