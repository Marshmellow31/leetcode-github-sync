import {
  buildNoReplyEmail,
  commitFilesAtomically,
  createUserRepo,
  fetchAuthenticatedUser,
  GitHubApiError,
  listUserRepos,
} from '../services/github-api.js';
import { pollForAccessToken, requestDeviceCode } from '../services/github-auth.js';
import type {
  ExtensionState,
  LeetCodeSubmissionPayload,
  RuntimeMessage,
  SyncRecord,
} from '../types/index.js';
import {
  buildCommitMessage,
  buildProblemReadme,
  buildReadmeFilePath,
  buildSolutionFilePath,
} from '../utils/formatter.js';
import {
  appendSyncRecord,
  getExtensionState,
  updateExtensionState,
} from '../utils/storage.js';

let deviceFlowAbortController: AbortController | null = null;
let syncQueue: Promise<unknown> = Promise.resolve();
const webRequestTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightSubmissionIds = new Set<string>();

function enqueueSync<T>(task: () => Promise<T>): Promise<T> {
  const next = syncQueue.then(task, task);
  syncQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function refreshBadge(state?: ExtensionState): Promise<void> {
  const current = state ?? (await getExtensionState());
  if (current.githubToken && current.repo && current.settings.autoSync) {
    await chrome.action.setBadgeText({ text: 'ON' });
    await chrome.action.setBadgeBackgroundColor({ color: '#2ea043' });
  } else if (current.githubToken) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#d29922' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

async function injectScriptsIntoOpenLeetCodeTabs(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://leetcode.com/*' });
    for (const tab of tabs) {
      if (!tab.id) continue;
      await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          files: ['injected/fetch-interceptor.js'],
          world: 'MAIN',
        })
        .catch(() => {});
      await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          files: ['content/leetcode-content.js'],
          world: 'ISOLATED',
        })
        .catch(() => {});
    }
  } catch {
    // ignore permission or tab errors
  }
}

async function sendSubmissionCheckToTab(
  tabId: number,
  submissionId: string,
  titleSlug?: string,
  manual = false,
): Promise<unknown> {
  const msg = {
    type: 'CHECK_SUBMISSION_ID',
    submissionId,
    titleSlug,
    manual,
  };
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // Tab was likely open before extension loaded — inject content script & retry
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/leetcode-content.js'],
      world: 'ISOLATED',
    });
    return await chrome.tabs.sendMessage(tabId, msg);
  }
}

async function handleStartDeviceFlow(clientId: string): Promise<ExtensionState> {
  if (deviceFlowAbortController) {
    deviceFlowAbortController.abort();
    deviceFlowAbortController = null;
  }

  const trimmedClientId = clientId.trim();
  const deviceData = await requestDeviceCode(trimmedClientId);
  const expiresAt = Date.now() + deviceData.expires_in * 1000;

  const state = await updateExtensionState({
    oauthClientId: trimmedClientId,
    deviceFlow: {
      status: 'pending',
      userCode: deviceData.user_code,
      verificationUri: deviceData.verification_uri,
      expiresAt,
    },
  });

  const controller = new AbortController();
  deviceFlowAbortController = controller;

  void pollForAccessToken(
    trimmedClientId,
    deviceData.device_code,
    deviceData.interval,
    deviceData.expires_in,
    controller.signal,
  )
    .then(async (token) => {
      const { user, commitEmail } = await fetchAuthenticatedUser(token);
      const updated = await updateExtensionState({
        githubToken: token,
        authMethod: 'oauth_device',
        user,
        commitEmail,
        deviceFlow: { status: 'success' },
      });
      await refreshBadge(updated);
    })
    .catch(async (err) => {
      if (controller.signal.aborted) {
        return;
      }
      const message = err instanceof Error ? err.message : 'GitHub authorization failed.';
      await updateExtensionState({
        deviceFlow: {
          status: 'error',
          error: message,
        },
      });
    })
    .finally(() => {
      if (deviceFlowAbortController === controller) {
        deviceFlowAbortController = null;
      }
    });

  return state;
}

async function handleSubmissionAccepted(payload: LeetCodeSubmissionPayload) {
  if (inFlightSubmissionIds.has(payload.submissionId)) {
    return {
      ok: true,
      skipped: true,
      reason: 'Submission is already being synced.',
    };
  }
  inFlightSubmissionIds.add(payload.submissionId);

  try {
    return await enqueueSync(async () => {
      const state = await getExtensionState();

    if (!state.settings.autoSync) {
      return { ok: true, skipped: true, reason: 'Auto-sync is paused in extension settings.' };
    }

    if (!state.githubToken || !state.user) {
      return {
        ok: false,
        error: 'Not signed in to GitHub. Click the LeetCode Sync extension icon to sign in.',
      };
    }

    if (!state.repo) {
      return {
        ok: false,
        error: 'No GitHub repository linked. Open the extension popup to create or select a repo.',
      };
    }

    if (state.syncedSubmissionIds.includes(payload.submissionId)) {
      return {
        ok: true,
        skipped: true,
        reason: 'This submission was already committed to GitHub.',
      };
    }

    const solutionPath = buildSolutionFilePath(payload, state.settings.folderStructure);
    const files = [{ path: solutionPath, content: payload.code }];

    if (state.settings.includeReadme) {
      const readmePath = buildReadmeFilePath(payload, state.settings.folderStructure);
      files.push({
        path: readmePath,
        content: buildProblemReadme(payload),
      });
    }

    const commitMessage = buildCommitMessage(payload);
    const commitEmail = state.commitEmail || buildNoReplyEmail(state.user);

    try {
      const result = await commitFilesAtomically({
        token: state.githubToken,
        repo: state.repo,
        user: state.user,
        commitEmail,
        message: commitMessage,
        files,
      });

      const record: SyncRecord = {
        submissionId: payload.submissionId,
        questionFrontendId: payload.questionFrontendId,
        title: payload.title,
        titleSlug: payload.titleSlug,
        difficulty: payload.difficulty,
        lang: payload.lang,
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        repoFullName: state.repo.fullName,
        filePath: solutionPath,
        runtimeDisplay: payload.runtimeDisplay,
        memoryDisplay: payload.memoryDisplay,
        syncedAt: Date.now(),
      };

      await appendSyncRecord(record);

      return {
        ok: true,
        commitUrl: result.commitUrl,
        commitSha: result.commitSha,
        repoFullName: state.repo.fullName,
      };
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 401) {
        return {
          ok: false,
          error: 'GitHub token expired or revoked. Please sign in again in the extension popup.',
        };
      }
      throw err;
    }
    });
  } finally {
    inFlightSubmissionIds.delete(payload.submissionId);
  }
}

async function handleMessage(message: RuntimeMessage): Promise<unknown> {
  switch (message.type) {
    case 'GET_STATE': {
      let state = await getExtensionState();
      if (
        state.deviceFlow.status === 'pending' &&
        state.deviceFlow.expiresAt &&
        Date.now() > state.deviceFlow.expiresAt
      ) {
        state = await updateExtensionState({ deviceFlow: { status: 'idle' } });
      }
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'SAVE_OAUTH_CLIENT_ID': {
      const state = await updateExtensionState({ oauthClientId: message.clientId.trim() });
      return { ok: true, state };
    }

    case 'START_DEVICE_FLOW': {
      const state = await handleStartDeviceFlow(message.clientId);
      return { ok: true, state };
    }

    case 'CANCEL_DEVICE_FLOW': {
      if (deviceFlowAbortController) {
        deviceFlowAbortController.abort();
        deviceFlowAbortController = null;
      }
      const state = await updateExtensionState({ deviceFlow: { status: 'idle' } });
      return { ok: true, state };
    }

    case 'LOGIN_WITH_PAT': {
      const token = message.token.trim();
      if (!token) {
        throw new Error('Please enter a GitHub Personal Access Token.');
      }
      const { user, commitEmail } = await fetchAuthenticatedUser(token);
      const state = await updateExtensionState({
        githubToken: token,
        authMethod: 'pat',
        user,
        commitEmail,
        deviceFlow: { status: 'idle' },
      });
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'LOGOUT': {
      if (deviceFlowAbortController) {
        deviceFlowAbortController.abort();
        deviceFlowAbortController = null;
      }
      const state = await updateExtensionState({
        githubToken: null,
        authMethod: null,
        user: null,
        commitEmail: null,
        repo: null,
        deviceFlow: { status: 'idle' },
      });
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'LIST_REPOS': {
      const state = await getExtensionState();
      if (!state.githubToken) {
        throw new Error('Not signed in to GitHub.');
      }
      const repos = await listUserRepos(state.githubToken);
      return { ok: true, repos };
    }

    case 'SELECT_REPO': {
      const state = await updateExtensionState({ repo: message.repo });
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'CREATE_REPO': {
      const state = await getExtensionState();
      if (!state.githubToken) {
        throw new Error('Not signed in to GitHub.');
      }
      const repo = await createUserRepo(
        state.githubToken,
        message.name,
        message.isPrivate,
        message.description,
      );
      const nextState = await updateExtensionState({ repo });
      await refreshBadge(nextState);
      return { ok: true, state: nextState, repo };
    }

    case 'UNLINK_REPO': {
      const state = await updateExtensionState({ repo: null });
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'UPDATE_SETTINGS': {
      const state = await updateExtensionState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...message.settings,
        },
      }));
      await refreshBadge(state);
      return { ok: true, state };
    }

    case 'CLEAR_HISTORY': {
      const state = await updateExtensionState({
        history: [],
        syncedSubmissionIds: [],
      });
      return { ok: true, state };
    }

    case 'SUBMISSION_ACCEPTED': {
      return await handleSubmissionAccepted(message.payload);
    }

    case 'SYNC_TAB_SUBMISSION': {
      return await sendSubmissionCheckToTab(
        message.tabId,
        message.submissionId,
        message.titleSlug,
        true,
      );
    }
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => sendResponse(result))
    .catch((err) => {
      const errorMsg = err instanceof Error ? err.message : 'Unexpected extension error.';
      sendResponse({ ok: false, error: errorMsg });
    });
  return true;
});

// Fallback network observer: trailing-edge debounce ensures the final check poll triggers sync
chrome.webRequest.onCompleted.addListener(
  (details) => {
    if (details.tabId < 0 || details.statusCode !== 200) return;
    const match = details.url.match(/\/submissions\/detail\/(\d+)\/check\/?/);
    if (!match) return;
    const submissionId = match[1];

    const existingTimer = webRequestTimers.get(submissionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    if (webRequestTimers.size > 200) {
      webRequestTimers.clear();
    }

    const timer = setTimeout(async () => {
      webRequestTimers.delete(submissionId);
      const state = await getExtensionState();
      if (!state.githubToken || !state.repo || !state.settings.autoSync) return;
      if (state.syncedSubmissionIds.includes(submissionId)) return;
      void sendSubmissionCheckToTab(details.tabId, submissionId).catch(() => {});
    }, 700);

    webRequestTimers.set(submissionId, timer);
  },
  { urls: ['https://leetcode.com/submissions/detail/*/check/*'] },
);

chrome.runtime.onInstalled.addListener(() => {
  void refreshBadge();
  void injectScriptsIntoOpenLeetCodeTabs();
});

chrome.runtime.onStartup.addListener(() => {
  void refreshBadge();
});
