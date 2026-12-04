#!/usr/bin/env node
// Validate animation metadata against the WebP headers without decoding the atlas.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const directory = resolve(root, 'art/anim');
const artMap = JSON.parse(readFileSync(resolve(root, 'src/art-map.json'), 'utf8'));
function dimensions(bytes) {
  if (bytes.length < 30 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('not a WebP image');
  const kind = bytes.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  if (kind === 'VP8L' && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (kind === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a)
    return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  throw new Error('unsupported WebP header');
}
const issues = [];
const ensure = (condition, message) => { if (!condition) issues.push(message); };
for (const entry of readdirSync(directory, { withFileTypes:true }).filter(item => item.isDirectory())) {
  const id = entry.name, folder = resolve(directory, id);
  try {
    const meta = JSON.parse(readFileSync(resolve(folder, `${id}.json`), 'utf8'));
    const path = resolve(folder, `${id}.webp`), bytes = readFileSync(path);
    const [width, height] = dimensions(bytes);
    ensure(/^[a-z][a-z0-9-]*$/.test(id) && meta.id === id && meta.version === 1, `${id}: invalid identity or version`);
    ensure(width <= 2048 && height <= 1024 && statSync(path).size <= 400 * 1024, `${id}: atlas exceeds size limits`);
    ensure(Array.isArray(meta.pivot) && meta.pivot.length === 2 && meta.pivot.every(Number.isFinite) && meta.bodyHeight > 0, `${id}: invalid pivot or body height`);
    const clips = Object.entries(meta.anims || {});
    ensure(clips.length > 0, `${id}: no clips`);
    for (const [name, clip] of clips) {
      const label = `${id}/${name}`;
      ensure(clip.renderScale === undefined || (Number.isFinite(clip.renderScale) && clip.renderScale > 0), `${label}: invalid render scale`);
      let clipWidth = width, clipHeight = height;
      if (clip.sheet) {
        ensure(typeof clip.sheet === 'string' && clip.sheet.startsWith(`anim/${id}-`) && typeof artMap[clip.sheet] === 'string', `${label}: invalid sheet key`);
        if (typeof artMap[clip.sheet] !== 'string') continue;
        const extraPath = resolve(root, 'art', artMap[clip.sheet]);
        const extraBytes = readFileSync(extraPath);
        [clipWidth, clipHeight] = dimensions(extraBytes);
        ensure(clipWidth <= 2048 && clipHeight <= 1024 && extraBytes.length <= 400 * 1024, `${label}: sheet exceeds size limits`);
      }
      ensure(Number.isFinite(clip.fps) && clip.fps > 0 && typeof clip.loop === 'boolean' && Array.isArray(clip.frames) && clip.frames.length > 0, `${label}: invalid clip`);
      if (!Array.isArray(clip.frames)) continue;
      for (const [index, f] of clip.frames.entries()) {
        ensure(f && [f.x,f.y,f.w,f.h,f.ox,f.oy].every(Number.isFinite) && f.x >= 0 && f.y >= 0 && f.w > 0 && f.h > 0 && f.x + f.w <= clipWidth && f.y + f.h <= clipHeight, `${label}: frame ${index} is outside the atlas`);
      }
      for (const [event, frame] of Object.entries(clip.events || {})) ensure(Number.isInteger(frame) && frame >= 0 && frame < clip.frames.length, `${label}: invalid ${event} event`);
      if (name === 'atk1' || name === 'atk2') ensure(Math.abs(clip.frames.length / clip.fps - 0.4) < 1e-9 && Number.isInteger(clip.events?.hit), `${label}: attack must last 0.4s and include an impact frame`);
    }
    console.log(`checked ${id}: ${width}×${height}, ${bytes.length} bytes`);
  } catch (err) { issues.push(`${id}: ${err.message}`); }
}
const fxDirectory = resolve(root, 'art/fx');
for (const entry of readdirSync(fxDirectory, { withFileTypes:true }).filter(item => item.isFile())) {
  const name = entry.name, match = name.match(/^.+_(\d+)f\.webp$/);
  try {
    ensure(!!match && Number(match[1]) > 0, `${name}: invalid VFX strip name`);
    if (!match || !Number(match[1])) continue;
    const path = resolve(fxDirectory, name), bytes = readFileSync(path);
    const [width, height] = dimensions(bytes);
    ensure(width % Number(match[1]) === 0 && height > 0, `${name}: width is not divisible by frame count`);
    ensure(bytes.length <= 30 * 1024, `${name}: VFX strip exceeds 30 KiB`);
    console.log(`checked ${name}: ${width}×${height}, ${bytes.length} bytes`);
  } catch (err) { issues.push(`${name}: ${err.message}`); }
}
if (issues.length) { for (const issue of issues) console.error('FAIL', issue); process.exitCode = 1; }
else console.log('PASS animation atlas metadata');
