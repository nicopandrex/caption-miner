import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-media-'));
const { findCached, AUDIO_DIR } = await import('./media.ts');

test('findCached ignores downloads that are still in progress', () => {
  const id = 'ab-cd_efgh1';
  for (const f of [`${id}.m4a.part`, `${id}.f137.mp4`, `${id}.temp.mp4`, `${id}.tmp.m4a`, `zz${id}.m4a`]) fs.writeFileSync(path.join(AUDIO_DIR, f), 'x');
  assert.equal(findCached(AUDIO_DIR, id), null);
  fs.writeFileSync(path.join(AUDIO_DIR, `${id}.m4a`), 'x');
  assert.equal(findCached(AUDIO_DIR, id), path.join(AUDIO_DIR, `${id}.m4a`));
});
