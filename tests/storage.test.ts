import assert from 'node:assert/strict';
import test from 'node:test';
import type { SyncRecord } from '../src/types/index.ts';
import {
  appendSyncRecord,
  DEFAULT_SETTINGS,
  getExtensionState,
  updateExtensionState,
} from '../src/utils/storage.ts';

function installMockChromeStorage() {
  const store: Record<string, unknown> = {};
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        async get(key: string) {
          return { [key]: store[key] };
        },
        async set(obj: Record<string, unknown>) {
          Object.assign(store, obj);
        },
      },
    },
  };
  return store;
}

test('storage returns default state and persists updates', async () => {
  installMockChromeStorage();

  const initial = await getExtensionState();
  assert.equal(initial.githubToken, null);
  assert.deepEqual(initial.settings, DEFAULT_SETTINGS);

  const updated = await updateExtensionState({
    settings: { ...DEFAULT_SETTINGS, folderStructure: 'difficulty' },
  });
  assert.equal(updated.settings.folderStructure, 'difficulty');

  const reloaded = await getExtensionState();
  assert.equal(reloaded.settings.folderStructure, 'difficulty');
});

test('appendSyncRecord prepends history and deduplicates submissionIds', async () => {
  installMockChromeStorage();

  const makeRecord = (id: string): SyncRecord => ({
    submissionId: id,
    questionFrontendId: '1',
    title: 'Two Sum',
    titleSlug: 'two-sum',
    difficulty: 'Easy',
    lang: 'python3',
    commitSha: `sha-${id}`,
    commitUrl: `https://github.com/u/r/commit/sha-${id}`,
    repoFullName: 'u/r',
    filePath: '0001-two-sum/0001-two-sum.py',
    syncedAt: Date.now(),
  });

  await appendSyncRecord(makeRecord('100'));
  const state = await appendSyncRecord(makeRecord('200'));

  assert.equal(state.history.length, 2);
  assert.equal(state.history[0].submissionId, '200');
  assert.deepEqual(state.syncedSubmissionIds, ['200', '100']);
});
