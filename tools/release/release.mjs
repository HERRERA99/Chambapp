#!/usr/bin/env node
// Release bookkeeping for the "Publicación" workflow (.github/workflows/release.yml).
//
// release-please only maintains the release pull request (skip-github-release). Whether a
// commit of main is a release, and which mutable aliases (latest, X.Y, X, extension-latest)
// it may move, is decided here from the git state at that exact SHA, so retries are
// idempotent and an old run never overwrites a newer release.
//
// Commands (all print `key=value` lines and append them to $GITHUB_OUTPUT when set):
//   context <sha> [--dispatch]  classify a commit of main
//   notes <version>             print the CHANGELOG.md section of a version
//   check-release <sha> <ver>   verify manifest, package.json and CHANGELOG agree on a release
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MANIFEST = '.release-please-manifest.json';
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** Parses "X.Y.Z" (no prerelease); null when it is not a plain version. */
export function parseVersion(text) {
  const match = SEMVER.exec(String(text ?? '').trim());
  return match ? match.slice(1).map(Number) : null;
}

/** Compares two "X.Y.Z" versions: negative, zero or positive. */
export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  if (!x || !y) throw new Error(`Versión no válida: ${!x ? a : b}`);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Root version of a release-please manifest text; null when absent, empty or not parseable. */
export function manifestVersion(text) {
  if (text == null) return null;
  try {
    const version = JSON.parse(text)['.'];
    return parseVersion(version) ? version : null;
  } catch {
    return null;
  }
}

/**
 * Classifies a commit of main.
 * @param {object} input
 * @param {string} input.sha            commit being published
 * @param {string|null} input.version   root version of the manifest at sha (null = none yet)
 * @param {string|null} input.parentVersion  same, at the first parent
 * @param {Record<string,string>} input.tags  existing `vX.Y.Z` tags → commit sha
 * @param {string} input.headSha        current head of main
 */
export function classify({ sha, version, parentVersion, tags, headSha }) {
  const isHead = sha === headSha;
  if (version == null) {
    // Before the first release (empty manifest) every commit is an ordinary commit.
    return { version: '', isRelease: false, isHead, isNewest: false };
  }
  const tag = `v${version}`;
  const tagged = tags[tag];
  const changed = version !== parentVersion;
  let isRelease = false;
  if (tagged === sha)
    isRelease = true; // retry of this release
  else if (changed) {
    if (tagged) {
      throw new Error(`El tag ${tag} ya existe y apunta a ${tagged}, no a ${sha}.`);
    }
    isRelease = true; // merge of the release pull request
  }
  // An unchanged version whose tag sits on an earlier commit is an ordinary commit.
  const isNewest = Object.keys(tags)
    .map((name) => name.slice(1))
    .filter((name) => parseVersion(name))
    .every((existing) => compareVersions(existing, version) <= 0);
  return { version, isRelease, isHead, isNewest };
}

/** Section `## X.Y.Z` (or `## [X.Y.Z](…)`) of a release-please CHANGELOG, without its heading. */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  // Fixed pattern (no input in the regex): `## 1.0.0 (date)` or `## [1.0.0](compare-url) (date)`.
  const heading = /^##\s+\[?(\d+\.\d+\.\d+)\]?(?:[(\s]|$)/;
  const start = lines.findIndex((line) => heading.exec(line)?.[1] === version);
  if (start < 0) return null;
  let end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
  if (end < 0) end = lines.length;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}

// ---------------------------------------------------------------- command line

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function gitOptional(...args) {
  try {
    return git(...args);
  } catch {
    return null;
  }
}

function output(values) {
  const text = Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  console.log(text);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${text}\n`);
}

function versionAt(ref) {
  return manifestVersion(gitOptional('show', `${ref}:${MANIFEST}`));
}

function releaseTags() {
  const tags = {};
  const text = gitOptional('ls-remote', '--tags', 'origin', 'refs/tags/v*') ?? '';
  for (const line of text.split('\n').filter(Boolean)) {
    const [sha, ref] = line.split(/\s+/);
    const name = ref.replace('refs/tags/', '');
    // Annotated tags are listed twice; the peeled line (^{}) holds the commit.
    if (name.endsWith('^{}')) tags[name.slice(0, -3)] = sha;
    else if (!(name in tags)) tags[name] = sha;
  }
  return Object.fromEntries(Object.entries(tags).filter(([name]) => parseVersion(name.slice(1))));
}

function successfulCi(sha) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('GITHUB_REPOSITORY no está definido.');
  const json = execFileSync(
    'gh',
    [
      'api',
      `repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&status=success&per_page=1`,
      '--jq',
      '.total_count',
    ],
    { encoding: 'utf8' },
  );
  return Number(json.trim()) > 0;
}

function commandContext(input, dispatch) {
  const sha = gitOptional('rev-parse', '--verify', `${input}^{commit}`);
  if (!sha) throw new Error(`«${input}» no es un commit de este repositorio.`);
  git('fetch', '--quiet', 'origin', 'main');
  if (dispatch) {
    if (gitOptional('merge-base', '--is-ancestor', sha, 'origin/main') === null) {
      throw new Error(`${sha} no pertenece a main.`);
    }
    if (!successfulCi(sha)) throw new Error(`${sha} no tiene una ejecución de CI en verde.`);
  }
  const result = classify({
    sha,
    version: versionAt(sha),
    parentVersion: gitOptional('rev-parse', '--verify', `${sha}^`) ? versionAt(`${sha}^`) : null,
    tags: releaseTags(),
    headSha: git('rev-parse', 'origin/main'),
  });
  output({
    sha,
    short: sha.slice(0, 7),
    version: result.version,
    is_release: result.isRelease,
    is_head: result.isHead,
    is_newest: result.isNewest,
  });
}

function commandCheckRelease(sha, version) {
  const manifest = versionAt(sha);
  const pkg = JSON.parse(git('show', `${sha}:package.json`)).version;
  const changelog = gitOptional('show', `${sha}:CHANGELOG.md`) ?? '';
  const problems = [];
  if (manifest !== version) problems.push(`el manifest dice ${manifest}`);
  if (pkg !== version) problems.push(`package.json dice ${pkg}`);
  if (!changelogSection(changelog, version)) problems.push('CHANGELOG.md no tiene su sección');
  if (problems.length)
    throw new Error(`La release ${version} no es coherente: ${problems.join('; ')}.`);
  console.log(`Release ${version} coherente en ${sha}.`);
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === 'context') return commandContext(args[0], args.includes('--dispatch'));
  if (command === 'notes') {
    const section = changelogSection(readFileSync('CHANGELOG.md', 'utf8'), args[0]);
    if (!section) throw new Error(`CHANGELOG.md no tiene la sección ${args[0]}.`);
    return console.log(section);
  }
  if (command === 'check-release') return commandCheckRelease(args[0], args[1]);
  throw new Error(
    'Uso: release.mjs context <sha> [--dispatch] | notes <ver> | check-release <sha> <ver>',
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
