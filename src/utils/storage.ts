import { DEFAULT_OAUTH_CLIENT_ID } from '../config.js';
import type { ExtensionState, SyncRecord, SyncSettings } from '../types/index.js';

const STORAGE_KEY = 'leetsync_state';
const MAX_HISTORY_ITEMS = 100;
const MAX_SYNCED_IDS = 500;

export const DEFAULT_SETTINGS: SyncSettings = {
  autoSync: true,
  folderStructure: 'flat',
  includeReadme: true,
};

export const DEFAULT_STATE: ExtensionState = {
  githubToken: null,
  authMethod: null,
  oauthClientId: DEFAULT_OAUTH_CLIENT_ID,
  user: null,
  commitEmail: null,
  repo: null,
  settings: { ...DEFAULT_SETTINGS },
  history: [],
  syncedSubmissionIds: [],
  deviceFlow: { status: 'idle' },
};

export async function getExtensionState(): Promise<ExtensionState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const stored = result[STORAGE_KEY] as Partial<ExtensionState> | undefined;
  if (!stored) {
    return { ...DEFAULT_STATE, settings: { ...DEFAULT_SETTINGS } };
  }
  return {
    ...DEFAULT_STATE,
    ...stored,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(stored.settings ?? {}),
    },
    deviceFlow: stored.deviceFlow ?? { status: 'idle' },
    history: Array.isArray(stored.history) ? stored.history : [],
    syncedSubmissionIds: Array.isArray(stored.syncedSubmissionIds)
      ? stored.syncedSubmissionIds
      : [],
  };
}

export async function updateExtensionState(
  updater: Partial<ExtensionState> | ((prev: ExtensionState) => ExtensionState),
): Promise<ExtensionState> {
  const prev = await getExtensionState();
  const next =
    typeof updater === 'function'
      ? updater(prev)
      : {
          ...prev,
          ...updater,
        };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function appendSyncRecord(record: SyncRecord): Promise<ExtensionState> {
  return updateExtensionState((prev) => {
    const nextHistory = [record, ...prev.history].slice(0, MAX_HISTORY_ITEMS);
    const nextIds = Array.from(
      new Set([record.submissionId, ...prev.syncedSubmissionIds]),
    ).slice(0, MAX_SYNCED_IDS);
    return {
      ...prev,
      history: nextHistory,
      syncedSubmissionIds: nextIds,
    };
  });
}
