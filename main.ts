// Token Launch Radar — the entry program (Node 22, standard library only).
//
// One run does four things, in order:
//   1. read the sealed snapshot (default /input/snapshot.json, or --input),
//   2. score every rankable pre-token protocol with lib/model.ts and refuse
//      to hand in a board the gate would refuse,
//   3. write board.json (the ranked board) and data.js (the page's dataset)
//      to the output directory (default /output, or MAKEFUN_OUTPUT_DIR),
//   4. copy dashboard/ and screenshots/ across and write dossier.json with
//      the vendored buildDossier, byte for byte what the scorer rebuilds.
//
// The run is pure: no clock, no randomness, no network, so the grader's two
// runs write identical bytes.
//
// Local dry run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

/** The gate's caps, mirrored so a bad hand-in fails here first, loudly. */
const DOSSIER_TEXT_BYTES = 65_536;
const SHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const DASH_LIMITS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Value of `--name value` or `--name=value` in argv, else the fallback. */
function option(name: string, fallback: string): string {
  const flag = `--${name}`;
  const at = process.argv.indexOf(flag);
  if (at >= 0 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  const glued = process.argv.find((a) => a.startsWith(`${flag}=`));
  return glued === undefined ? fallback : glued.slice(flag.length + 1);
}

function fail(message: string): never {
  process.stderr.write(`radar: ${message}\n`);
  process.exit(1);
}

const inputArg = option('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) fail(`no snapshot at ${snapshotPath} — pass --input <file|dir> or mount the sealed /input`);
const outputDir = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) fail(`the model produced a board the gate refuses: ${problem}`);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy a directory's plain files (dotfiles skipped) and return their names. */
function copyPlainFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

const dashFiles = copyPlainFiles(join(repoDir, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyPlainFiles(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'));
if (shotFiles.length < 3 || shotFiles.length > 4) fail(`screenshots/ holds ${shotFiles.length} images — hand in 3 or 4`);
for (const name of shotFiles) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name}: names are letters, digits and . _ -, up to 128 characters`);
}

// Written last, from the finished output tree, so the bytes are the scorer's own.
const dossier = buildDossier(outputDir, { text_max_bytes: DOSSIER_TEXT_BYTES, screenshots: SHOT_LIMITS, dashboard: DASH_LIMITS });
writeFileSync(join(outputDir, 'dossier.json'), dossier);

process.stdout.write(
  `radar: snapshot of ${snapshot.as_of}: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ` +
    `${radar.comp_size} trading comps (global multiple ${radar.global_multiple}x)\n` +
    `radar: ranked ${board.length} pre-token protocols (${radar.early_size} below the floor); wrote board.json, data.js, ` +
    `dashboard/ (${dashFiles.length} files), screenshots/ (${shotFiles.length}) and dossier.json (${dossier.length} bytes)\n`,
);
