// GS-008: a save filled to every bound at the end of content (tests/fixtures/save/full.json, written by
// `python3 src/check-save-size.py --write`) must upload within 70% of the 64 KB server limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GEAR_BAG_MAX, HEROES, SKINS, SAVE_VER, STAGE_OPEN, STAR_MAX } from '../src/rules.js';
import { GEAR_MAIL_MAX } from '../src/game-data.js';
import { validGameData } from '../supabase/functions/save/handler.mjs';

const LIMIT = 65536;
const full = JSON.parse(readFileSync(new URL('./fixtures/save/full.json', import.meta.url), 'utf8'));
const upload = data => JSON.stringify({ base_revision: 999999999, save_ver: data.ver, data, device_id: 'x'.repeat(36), client_version: '0.999.999' });

test('the full end-of-content save uploads within 70% of the 64 KB limit', () => {
  const bytes = new TextEncoder().encode(upload(full)).byteLength;
  assert.ok(bytes <= LIMIT * 0.7, `${bytes} bytes, budget ${LIMIT * 0.7}`);
});

test('the full save is still full for the current limits, and the server accepts it', () => {
  assert.equal(full.ver, SAVE_VER, 'refresh the fixture after a save format change');
  assert.equal(full.bag.length, GEAR_BAG_MAX);
  assert.equal(full.mail.items.filter(m => String(m.id).startsWith('gear-')).length, GEAR_MAIL_MAX);
  assert.equal(full.pendingOffline.gear.length, 200);   // rollIdleGear's cap
  assert.deepEqual(Object.keys(full.owned).sort(), Object.keys(HEROES).sort());
  assert.ok(Object.values(full.owned).every(o => o.star === STAR_MAX));
  assert.ok(SKINS.every(k => full.skins[k.id] === true));
  assert.equal(Object.keys(full.clearedStage).length, STAGE_OPEN);
  assert.ok(validGameData(full));
});
