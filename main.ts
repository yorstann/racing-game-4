// Teluk Senja Grand Prix — the hand-in program for the racing-game-4 entry.
//
// The game itself is a static site in game/ (a pseudo-3D OutRun-style sunset
// bay circuit: three laps around Teluk Senja, three player cars, four
// rubber-banding rivals, boost pads, a full HUD, engine sound, and a cockpit
// view with a working dashboard). This file does not play it; it packages it
// for the make.fun judge. It copies game/ and screenshots/ next to this file
// into the output directory and writes dossier.json there, using the vendored
// make.fun library (vendor/makefun-game.ts) to build the dossier.
//
// Run it locally with:
//   MAKEFUN_OUTPUT_DIR=/tmp/out-racing4 node main.ts
// In the grader the output directory is /output (the MAKEFUN_OUTPUT_DIR
// variable is unset there), so the default below is '/output'.
//
// Node 22, standard library only. No network, no build step, no install.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  buildDossier,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// ------------------------------------------------------------------ paths

/** The directory this file lives in; game/ and screenshots/ sit beside it. */
const repoRoot = fileURLToPath(new URL('.', import.meta.url));

/** Where the hand-in goes: the environment's override, else the grader's /output. */
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** The scorer's caps, taken from the bounty's gate.json. Only text_max_bytes
 *  shapes the dossier's bytes; the rest refuse an entry the scorer would
 *  refuse — more than 4 screenshots or one over 256 KiB, more than 993 files
 *  in game/ or 48 MiB of game files in all, or a game path over 1000 bytes
 *  (game/ counts beside /output's own 1000-entry cap, its screenshots/ and
 *  dossier.json, which is why the file cap is 993 and not 1000). */
const dossierCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// ------------------------------------------------------------------ helpers

/** Thousands separators, for readable sizes in the refusal report. */
function pretty(n: number): string {
  return n.toLocaleString('en-US');
}

/** True when `path` exists and is a directory; false for anything else. */
function isDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A directory's entries, or [] when it cannot be listed (with a refusal line). */
function listDir(path: string, shown: string, problems: string[]) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    problems.push(`dossier: ${shown} cannot be read`);
    return [];
  }
}

/** Copy one whole tree (game/ or screenshots/) into the output directory. */
function mirrorTree(name: 'game' | 'screenshots'): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

// ------------------------------------------------------------------ refusal report
//
// buildDossier stops at the first thing it refuses. When it does, this
// section re-walks the output directory itself and lists every refusal it
// can find — caps with the path over them and what was measured, or another
// rule a file breaks — so a local run shows the whole picture at once.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The first 8 bytes of a file, for the PNG/JPEG sniff. */
function firstBytes(path: string): Buffer {
  const head = Buffer.alloc(8);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  return head;
}

/** True when the 8 bytes open a PNG, or the first 3 open a JPEG. */
function looksLikeImage(head: Buffer): boolean {
  return head.equals(PNG_SIGNATURE) || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff);
}

/** Every game-tree refusal: entry count, total bytes, long paths, index.html. */
function gameProblems(problems: string[]): void {
  const tree = join(outputDir, 'game');
  const maxEntries = dossierCaps.game_max_files ?? Infinity;
  const maxBytes = dossierCaps.game_max_bytes ?? Infinity;
  const maxPath = dossierCaps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;

  if (!isDir(tree)) {
    problems.push('dossier: game/ is missing or not a directory (it is a directory of static files, its index.html at its root)');
    return;
  }

  const files: { path: string; bytes: number }[] = [];
  const subdirs: string[] = [];
  const overlong: string[] = [];
  const perTop = new Map<string, number>();
  let entries = 0;
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop()!;
    const shown = rel === '' ? 'game/' : `game/${rel}/`;
    for (const entry of listDir(rel === '' ? tree : join(tree, rel), shown, problems)) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      const pathBytes = Buffer.byteLength(path);
      if (pathBytes > maxPath) {
        overlong.push(`dossier cap: game/${path} is a path of ${pretty(pathBytes)} bytes (max ${pretty(maxPath)})`);
      }
      entries++;
      const top = path.split('/')[0]!;
      if (rel !== '') perTop.set(top, (perTop.get(top) ?? 0) + 1);
      const st = lstatSync(join(tree, path));
      if (st.isDirectory()) {
        subdirs.push(path);
        pending.push(path);
      } else if (st.isFile()) {
        files.push({ path, bytes: st.size });
      } else {
        problems.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
  }

  problems.push(...overlong.slice(0, 5));
  if (overlong.length > 5) {
    problems.push(`dossier cap: ... and ${pretty(overlong.length - 5)} more paths under game/ over ${pretty(maxPath)} bytes`);
  }
  if (entries > maxEntries) {
    const busiest = [...perTop]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([top, count]) => `game/${top}/ (${pretty(count)})`);
    problems.push(
      `dossier cap: game/ has ${pretty(entries)} files and directories (max ${pretty(maxEntries)})` +
        (busiest.length > 0 ? `; the most in ${busiest.join(', ')}` : ''),
    );
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > maxBytes) {
    const biggest = [...files]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((f) => `game/${f.path} (${pretty(f.bytes)} bytes)`);
    problems.push(`dossier cap: game/'s files come to ${pretty(total)} bytes (max ${pretty(maxBytes)}); the largest: ${biggest.join(', ')}`);
  }
  const index = files.find((f) => f.path === 'index.html');
  if (subdirs.includes('index.html')) {
    problems.push('dossier: game/index.html is a directory, not the page');
  } else if (index === undefined) {
    problems.push("dossier: game/index.html is missing (the page a browser opens, at game/'s root)");
  } else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    problems.push(`dossier cap: game/index.html is ${pretty(index.bytes)} bytes (max ${pretty(INDEX_HTML_MAX_BYTES)})`);
  }
}

/** Every screenshots/ refusal: count, per-file size, name shape, PNG/JPEG sniff. */
function shotProblems(problems: string[]): void {
  const shotsDir = join(outputDir, 'screenshots');
  const maxShots = Math.min(dossierCaps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(dossierCaps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);

  if (!isDir(shotsDir)) {
    problems.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
    return;
  }
  const shots = listDir(shotsDir, 'screenshots/', problems)
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (shots.length === 0) {
    problems.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  }
  if (shots.length > maxShots) {
    problems.push(`dossier cap: screenshots/ has ${pretty(shots.length)} files (max ${pretty(maxShots)}): ${shots.join(', ')}`);
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    if (!SHOT_NAME.test(name)) {
      problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    }
    const bytes = lstatSync(path).size;
    if (bytes > maxShotBytes) {
      problems.push(`dossier cap: screenshots/${name} is ${pretty(bytes)} bytes (max ${pretty(maxShotBytes)})`);
    }
    if (!looksLikeImage(firstBytes(path))) {
      problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
}

/** The full refusal list: game-tree problems, then screenshot problems. */
function collectRefusals(): string[] {
  const problems: string[] = [];
  gameProblems(problems);
  shotProblems(problems);
  return problems;
}

/** What this program prints on stderr when buildDossier refuses: every
 *  refusal the re-walk finds, then buildDossier's own words. */
function refusalReport(err: Error): string {
  let found: string[] = [];
  try {
    found = collectRefusals();
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still
    // name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

// ------------------------------------------------------------------ hand-in

mkdirSync(outputDir, { recursive: true });
mirrorTree('game');
mirrorTree('screenshots');

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, dossierCaps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from you, so a local run is where you
  // read this before you submit.
  console.error(refusalReport(err));
  process.exitCode = 1;
}
