// The game script (#67 B-2). The game lives in src/game/ as parts named `NN-name.js`; the build joins them in
// file-name order into one classic script, exactly as the single src/game.js used to be:
// - every part shares one top-level scope (S, battle, ...), so a part may use names from any other part, but a
//   top-level `const`/`let` must be declared in a part that sorts before code that runs at load time and reads it;
// - the device build loads the result as a classic script (Playwright checks read globals such as S), the cloud
//   build imports it as a module (vite.config.mjs);
// - a new part needs only a new file with a two-digit prefix that puts it in the right place.
// Shared rules and data stay in src/rules.js; game.js reads them as page globals.
import { readdirSync, readFileSync } from 'node:fs';

export const GAME_DIR = new URL('./game/', import.meta.url);
const PART = /^\d{2}-[a-z0-9-]+\.js$/;

export function gameParts() {
  const files = readdirSync(GAME_DIR).filter(f => f.endsWith('.js')).sort();
  const odd = files.filter(f => !PART.test(f));
  if (odd.length) throw new Error(`src/game/ files must be named NN-name.js: ${odd.join(', ')}`);
  return files.map(f => new URL(f, GAME_DIR));
}

export function gameSource() {
  // #191: the build markers are LF; a CRLF working tree must not hide them.
  return gameParts().map(u => readFileSync(u, 'utf8')).join('').replace(/\r\n/g, '\n');
}
