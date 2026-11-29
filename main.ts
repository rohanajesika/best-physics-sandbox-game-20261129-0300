// Breakwright — Physics Sandbox: the hand-in program.
//
// The game itself is the static site in game/ (open game/index.html in a
// browser and play). This program packages it the way make.fun grades it:
// it copies game/ and screenshots/ into the output directory and writes
// dossier.json there with the kit's vendored library, under the gate's own
// caps, so a local run shows exactly what the grader will see. It runs on
// Node 22 with the standard library only, offline, and writes the same
// bytes every time.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   node serve.ts   # play the game at http://localhost:8080

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DossierError } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The grader mounts the output directory; clear only what is inside it,
// never the directory itself, then lay down a fresh copy of the entry.
mkdirSync(outDir, { recursive: true });
for (const name of readdirSync(outDir)) {
  rmSync(join(outDir, name), { recursive: true, force: true });
}
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

// The gate's caps, as the kit states them: the dossier text is capped, at
// most four screenshots of 256 KiB, at most 993 files and 48 MiB in game/.
// They are passed inline at the call site, in the shape the gate reads.
try {
  const dossierBytes = buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes);
  const summary = JSON.parse(new TextDecoder().decode(dossierBytes));
  console.log(`main.ts: wrote dossier.json (${dossierBytes.length} bytes) for Breakwright`);
  if (summary.game?.totals) console.log(`main.ts: ${JSON.stringify(summary.game.totals)}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: the gate would refuse this entry: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
