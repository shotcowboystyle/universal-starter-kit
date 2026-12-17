/**
 * `mpo update`: bring the monorepo's changes into a project as a three-way
 * merge that is NEVER committed.
 *
 *   base   = the scaffold the project started from: the monorepo at the
 *            commit recorded in .mpo.json, pruned with the recorded apps
 *            and services
 *   ours   = the project's HEAD (every commit the project made)
 *   theirs = the same scaffold at the commit the running CLI was built from
 *            (or --source/--checkout)
 *
 * Every product app is a renamed apps/web on both sides, so a change to
 * the One app lands in each of them. The merged tree goes into the index
 * and worktree; the commit line is printed; a dirty tree is refused up
 * front. Adopted projects (`mpo adopt`) merge their piece fragments the
 * same way; projects from the retired template scaffolder reconcile from an
 * empty base once and are clone-derived afterwards.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { isGitUrl, monorepoCheckout, monorepoUrl, resolveSource } from '../source';
import type { SourceSpec } from '../source';

import { finishMerge, git, gitOut, landTree, mergeScaffolds, projectRootOf, requireCleanTree } from './merge';
import { isNoopMerge } from './merge-outcome';
import { scaffoldPieces } from './pieces';
import { PROVENANCE_FILE, cliVersion, mpoRange, packageJsonName, readProvenance, writeProvenance } from './provenance';
import type { MpoProvenance } from './provenance';
import { archiveSubtree, scaffoldToTemp } from './scaffold';
import type { TempScaffold } from './scaffold';

export interface UpdateAppOptions {
  skipInstall?: boolean;
  /** Override the semver range written for @repo/* deps. */
  version?: string;
  /** Path or url to update from (default: the CLI's recorded source). */
  source?: string;
  /** Commit, tag or branch at that source (default: the CLI's source commit). */
  checkout?: string;
  verbose?: boolean;
}

const isSha = (ref: string): boolean => /^[0-9a-f]{40}$/u.test(ref);

const ALREADY_UP_TO_DATE = '\n✅ already up to date';

const isNonEmpty = (value: string | undefined): value is string => value !== undefined && value !== '';

/** The commit a source spec names, when it can be known without scaffolding. */
const resolveSha = async (spec: SourceSpec): Promise<string | undefined> => {
  if (isSha(spec.ref)) {
    return spec.ref;
  }
  if (isGitUrl(spec.source)) {
    return undefined;
  }
  try {
    return await gitOut(spec.source, ['rev-parse', '--verify', `${spec.ref}^{commit}`]);
  } catch {
    // Unknown locally: the scaffold resolves it instead.
    return undefined;
  }
};

// pnpm-lock.yaml stays pinned to HEAD through the merge, so a merge that
// removes .pnpmfile.cjs leaves its checksum behind, and pnpm re-resolves every
// dependency over the mismatch instead of keeping the lockfile's pins.
const dropStalePnpmfileChecksum = async (projectDir: string): Promise<void> => {
  const lockfile = path.join(projectDir, 'pnpm-lock.yaml');
  if (existsSync(path.join(projectDir, '.pnpmfile.cjs')) || !existsSync(lockfile)) {
    return;
  }
  const lock = readFileSync(lockfile, 'utf-8');
  const stripped = lock.replace(/^pnpmfileChecksum: .*\n\n?/mu, '');
  if (stripped === lock) {
    return;
  }
  writeFileSync(lockfile, stripped);
  await git(projectDir, ['add', '--', 'pnpm-lock.yaml']);
};

interface TempDir {
  dir: string;
  cleanup: () => void;
}

const tempDir = (): TempDir => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mpo-update-'));
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

/** templates/pieces of some CLI version; `root` is absent when the current ones serve. */
interface PiecesRoot {
  root?: string;
  cleanup: () => void;
}

const currentPieces = (): PiecesRoot => ({
  cleanup: () => {
    // Nothing to remove: the current templates are used in place.
  },
});

/**
 * templates/pieces as they were at another CLI version: the monorepo tag
 * v<version>, from the CLI's source (or --source). Falls back to the
 * current templates with a warning, which degrades that merge to two-way.
 */
const piecesRootAt = async (version: string, options: UpdateAppOptions): Promise<PiecesRoot> => {
  if (version === cliVersion()) {
    return currentPieces();
  }
  const scratch = tempDir();
  const source = options.source ?? monorepoCheckout() ?? monorepoUrl;
  try {
    await archiveSubtree(source, `v${version}`, 'packages/cli/templates/pieces', scratch.dir);
    return { root: path.join(scratch.dir, 'packages/cli/templates/pieces'), cleanup: scratch.cleanup };
  } catch {
    // Safe to continue: the warning below says the merge degrades to two-way.
    scratch.cleanup();
    console.warn(
      `⚠️  could not read templates/pieces at v${version} from ${source}; ` +
        "using the current pieces as the merge base (changes since that version won't land).",
    );
    return currentPieces();
  }
};

const updateAdopted = async (
  projectDir: string,
  provenance: MpoProvenance,
  options: UpdateAppOptions,
): Promise<void> => {
  const currentVersion = cliVersion() ?? '0.0.0';
  const targetRange = mpoRange(options.version, currentVersion);
  const { name } = provenance;
  if (name === undefined) {
    throw new Error(`${PROVENANCE_FILE} of an adopted project records no name`);
  }
  const firstReconcile = provenance.reconciled === false;
  console.log(`\nmpo update (adopted): cli ${provenance.cliVersion} → ${currentVersion}`);
  console.log(`  pieces  ${provenance.pieces.join(', ')}`);
  console.log(`  project ${name}\n`);
  if (firstReconcile) {
    console.log('⚠️  FIRST UPDATE AFTER ADOPTION: piece files are reconciled against the');
    console.log('   piece templates from an empty merge base. Diffs and conflicts on');
    console.log('   hand-copied piece files are EXPECTED — resolve the markers and');
    console.log('   commit. Later updates merge three-way and stay quiet.\n');
  }

  const base = tempDir();
  const theirs = tempDir();
  let oldPieces = currentPieces();
  const { pieces } = provenance;
  try {
    if (!firstReconcile) {
      oldPieces = await piecesRootAt(provenance.cliVersion, options);
      scaffoldPieces(base.dir, {
        name,
        mpoVersion: provenance.mpoVersion ?? `^${provenance.cliVersion}`,
        pieces: provenance.pieces,
        root: oldPieces.root,
      });
    }
    scaffoldPieces(theirs.dir, { name, mpoVersion: targetRange, pieces });

    const outcome = await mergeScaffolds({
      projectDir,
      baseDir: firstReconcile ? undefined : base.dir,
      theirsDir: theirs.dir,
      baseLabel: `mpo pieces ${provenance.cliVersion}`,
      theirsLabel: `mpo pieces ${currentVersion}`,
    });
    // The update reconciles the project, so the "never reconciled" flag goes.
    const next: MpoProvenance = { ...provenance, cliVersion: currentVersion, mpoVersion: targetRange, pieces };
    delete next.reconciled;
    if (isNoopMerge(outcome)) {
      if (provenance.cliVersion !== currentVersion || provenance.mpoVersion !== targetRange || firstReconcile) {
        writeProvenance(projectDir, next);
        console.log(`${ALREADY_UP_TO_DATE}; ${PROVENANCE_FILE} refreshed — commit it`);
      } else {
        console.log(ALREADY_UP_TO_DATE);
      }
      return;
    }
    await landTree(projectDir, outcome.mergedTree);
    writeProvenance(projectDir, next);
    await finishMerge(projectDir, outcome, `chore: mpo update ${provenance.cliVersion} → ${currentVersion}`, options);
  } finally {
    base.cleanup();
    theirs.cleanup();
    oldPieces.cleanup();
  }
};

const announceCloneUpdate = (provenance: MpoProvenance, nextSpec: SourceSpec): void => {
  const recorded = provenance.source;
  console.log(
    `\nmpo update: ${recorded ? recorded.sha.slice(0, 12) : '(template-era project)'} → ${nextSpec.source} @ ${nextSpec.ref}`,
  );
  console.log(`  apps      ${provenance.apps.join(', ')}`);
  console.log(`  services  ${provenance.services.length ? provenance.services.join(', ') : '(none)'}`);
  if (!recorded) {
    console.log('\n⚠️  This project came from the retired template scaffolder, so there is no');
    console.log("   scaffold to use as a merge base. The monorepo's One app is merged in");
    console.log('   from an empty base once: expect additions and conflicts on shared files.');
    console.log('   Pin what is yours in .updateignore first if needed. After this update the');
    console.log(`   project is clone-derived and later updates merge three-way.\n`);
  }
};

interface CloneMerge {
  projectDir: string;
  provenance: MpoProvenance;
  options: UpdateAppOptions;
  nextSpec: SourceSpec;
  theirs: TempScaffold;
  /** Package name both scaffolds carry. */
  name: string;
}

/** Where the project's scaffold is read from: --source, else the recorded url, else the update's own source. */
const cloneSourceUrl = ({ provenance, options, nextSpec }: CloneMerge): string =>
  options.source ?? provenance.source?.url ?? nextSpec.source;

/** The recorded commit scaffolded as the merge base; none for a template-era project (empty base). */
const scaffoldRecordedBase = async (merge: CloneMerge): Promise<TempScaffold | undefined> => {
  const { provenance, options, name } = merge;
  const recorded = provenance.source;
  if (!recorded) {
    return undefined;
  }
  // The recorded commit is read from the same source (a mirror or a local clone must hold that commit too).
  return await scaffoldToTemp({
    source: cloneSourceUrl(merge),
    ref: recorded.sha,
    apps: provenance.apps,
    services: provenance.services,
    mpoVersion: `^${provenance.cliVersion}`,
    name,
    verbose: options.verbose,
  });
};

/** Provenance written once the project sits at the new scaffold commit. */
const nextCloneProvenance = (merge: CloneMerge): MpoProvenance => ({
  cliVersion: merge.theirs.provenance.cliVersion || (cliVersion() ?? '0.0.0'),
  source: { sha: merge.theirs.provenance.source.sha, url: cloneSourceUrl(merge) },
  apps: merge.provenance.apps,
  services: merge.provenance.services,
  pieces: [],
});

const dropProvenanceFiles = (...scaffolds: (TempScaffold | undefined)[]): void => {
  for (const scaffold of scaffolds) {
    if (scaffold) {
      rmSync(path.join(scaffold.dir, PROVENANCE_FILE), { force: true });
    }
  }
};

const mergeCloneScaffolds = async ({ projectDir, provenance, theirs }: CloneMerge, base: TempScaffold | undefined) =>
  await mergeScaffolds({
    projectDir,
    baseDir: base?.dir,
    theirsDir: theirs.dir,
    baseLabel: provenance.source ? `mpo scaffold ${provenance.source.sha}` : 'mpo scaffold (empty base)',
    theirsLabel: `mpo scaffold ${theirs.provenance.source.sha}`,
  });

/** `<old sha> → <new sha>` for the commit line; a template-era project has no old sha. */
const cloneUpdateLabel = (recorded: MpoProvenance['source'], nextSha: string): string =>
  `${recorded ? recorded.sha.slice(0, 12) : 'template'} → ${nextSha.slice(0, 12)}`;

/** Scaffold the recorded base (if any), merge it with theirs into the project, and record the new provenance. */
const mergeClone = async (merge: CloneMerge): Promise<void> => {
  const { projectDir, provenance, options, theirs } = merge;
  const base = await scaffoldRecordedBase(merge);
  try {
    dropProvenanceFiles(theirs, base);
    const outcome = await mergeCloneScaffolds(merge, base);
    const next = nextCloneProvenance(merge);
    if (isNoopMerge(outcome)) {
      writeProvenance(projectDir, next);
      console.log(`${ALREADY_UP_TO_DATE}; ${PROVENANCE_FILE} refreshed — commit it`);
      return;
    }
    await landTree(projectDir, outcome.mergedTree);
    await dropStalePnpmfileChecksum(projectDir);
    writeProvenance(projectDir, next);
    const label = cloneUpdateLabel(provenance.source, theirs.provenance.source.sha);
    await finishMerge(projectDir, outcome, `chore: mpo update ${label}`, options);
  } finally {
    base?.cleanup();
  }
};

/** --source/--checkout pick the commit to update to; otherwise the CLI's own source commit. */
const resolveNextSpec = (options: UpdateAppOptions): SourceSpec => {
  const nextSpec = resolveSource({ source: options.source, checkout: options.checkout });
  if (isNonEmpty(nextSpec.warning)) {
    console.warn(`⚠️  ${nextSpec.warning}`);
  }
  return nextSpec;
};

/** The project already sits at the commit it would update to (unless --version asks for a new range). */
const isAtRecordedCommit = async (recorded: MpoProvenance['source'], nextSpec: SourceSpec): Promise<boolean> =>
  recorded !== undefined && (await resolveSha(nextSpec)) === recorded.sha;

const updateClone = async (projectDir: string, provenance: MpoProvenance, options: UpdateAppOptions): Promise<void> => {
  const recorded = provenance.source;
  const { apps } = provenance;
  if (!apps.length) {
    throw new Error(`${PROVENANCE_FILE} lists no product apps — nothing to update`);
  }

  // theirs: the CLI's source commit unless --source/--checkout say otherwise.
  const nextSpec = resolveNextSpec(options);
  const pinnedVersion = isNonEmpty(options.version);
  announceCloneUpdate(provenance, nextSpec);

  if (!pinnedVersion && (await isAtRecordedCommit(recorded, nextSpec))) {
    console.log(ALREADY_UP_TO_DATE);
    return;
  }

  // Both scaffolds carry the project's own root package name, so the name
  // never reads as a change (an empty base would otherwise conflict on it).
  const name = packageJsonName(projectDir) ?? path.basename(projectDir);
  const theirs = await scaffoldToTemp({
    source: nextSpec.source,
    ref: nextSpec.ref,
    apps,
    services: provenance.services,
    mpoVersion: isNonEmpty(options.version) ? mpoRange(options.version) : undefined,
    name,
    verbose: options.verbose,
  });
  try {
    if (!pinnedVersion && theirs.provenance.source.sha === recorded?.sha) {
      console.log(ALREADY_UP_TO_DATE);
      return;
    }
    await mergeClone({ projectDir, provenance, options, nextSpec, theirs, name });
  } finally {
    theirs.cleanup();
  }
};

export const updateApp = async (options: UpdateAppOptions = {}): Promise<void> => {
  const projectDir = await projectRootOf('mpo update');
  await requireCleanTree(projectDir, 'mpo update');
  const provenance = readProvenance(projectDir);
  if (!provenance) {
    throw new Error(
      `${PROVENANCE_FILE} not found — this project has no scaffold provenance.\n` +
        '  - hand-copied piece files from the templates? bring it under management:\n' +
        '      mpo adopt --<piece> [...]\n' +
        '  - scaffolded from the monorepo before provenance existed? write .mpo.json:\n' +
        '      { "cliVersion": "<cli>", "source": { "sha": "<commit>", "url": "<repo>" },\n' +
        '        "apps": ["<name>"], "services": [], "pieces": [] }',
    );
  }
  if (provenance.template === 'none') {
    await updateAdopted(projectDir, provenance, options);
    return;
  }
  await updateClone(projectDir, provenance, options);
};
