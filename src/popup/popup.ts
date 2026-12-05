import { DEFAULT_OAUTH_CLIENT_ID } from '../config.js';
import type {
  ExtensionState,
  FolderStructure,
  GitHubRepo,
  RuntimeMessage,
} from '../types/index.js';
import { getLanguageMeta } from '../utils/languages.js';

interface RuntimeResponse {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  state?: ExtensionState;
  repos?: GitHubRepo[];
}

async function sendMessage(message: RuntimeMessage): Promise<RuntimeResponse> {
  try {
    return (await chrome.runtime.sendMessage(message)) as RuntimeResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Extension background service is unavailable.',
    };
  }
}

const el = {
  statusPill: document.getElementById('status-pill')!,
  errorBanner: document.getElementById('error-banner')!,
  infoBanner: document.getElementById('info-banner')!,

  authView: document.getElementById('auth-view')!,
  repoView: document.getElementById('repo-view')!,
  dashboardView: document.getElementById('dashboard-view')!,

  tabOauth: document.getElementById('tab-oauth')!,
  tabPat: document.getElementById('tab-pat')!,
  panelOauth: document.getElementById('panel-oauth')!,
  panelPat: document.getElementById('panel-pat')!,

  oauthSetupBox: document.getElementById('oauth-setup-box')!,
  oauthClientIdGroup: document.getElementById('oauth-client-id-group')!,
  oauthPendingBox: document.getElementById('oauth-pending-box')!,
  oauthClientIdInput: document.getElementById('oauth-client-id') as HTMLInputElement,
  btnStartOauth: document.getElementById('btn-start-oauth') as HTMLButtonElement,
  deviceUserCode: document.getElementById('device-user-code')!,
  btnCopyCode: document.getElementById('btn-copy-code') as HTMLButtonElement,
  btnOpenVerify: document.getElementById('btn-open-verify') as HTMLButtonElement,
  btnCancelOauth: document.getElementById('btn-cancel-oauth') as HTMLButtonElement,

  patInput: document.getElementById('pat-input') as HTMLInputElement,
  btnLoginPat: document.getElementById('btn-login-pat') as HTMLButtonElement,

  repoUserAvatar: document.getElementById('repo-user-avatar') as HTMLImageElement,
  repoUserLogin: document.getElementById('repo-user-login')!,
  repoCommitEmail: document.getElementById('repo-commit-email')!,
  btnLogoutRepo: document.getElementById('btn-logout-repo') as HTMLButtonElement,

  tabCreateRepo: document.getElementById('tab-create-repo')!,
  tabExistingRepo: document.getElementById('tab-existing-repo')!,
  panelCreateRepo: document.getElementById('panel-create-repo')!,
  panelExistingRepo: document.getElementById('panel-existing-repo')!,
  newRepoName: document.getElementById('new-repo-name') as HTMLInputElement,
  newRepoPrivate: document.getElementById('new-repo-private') as HTMLInputElement,
  btnCreateRepo: document.getElementById('btn-create-repo') as HTMLButtonElement,
  repoSearch: document.getElementById('repo-search') as HTMLInputElement,
  btnRefreshRepos: document.getElementById('btn-refresh-repos') as HTMLButtonElement,
  repoList: document.getElementById('repo-list')!,

  dashUserAvatar: document.getElementById('dash-user-avatar') as HTMLImageElement,
  dashUserLogin: document.getElementById('dash-user-login')!,
  dashCommitEmail: document.getElementById('dash-commit-email')!,
  btnLogoutDash: document.getElementById('btn-logout-dash') as HTMLButtonElement,
  dashRepoLink: document.getElementById('dash-repo-link') as HTMLAnchorElement,
  dashRepoBranch: document.getElementById('dash-repo-branch')!,
  dashRepoVis: document.getElementById('dash-repo-vis')!,
  privateGraphTip: document.getElementById('private-graph-tip')!,
  activeProblemBanner: document.getElementById('active-problem-banner')!,
  btnChangeRepo: document.getElementById('btn-change-repo') as HTMLButtonElement,
  activeSubmissionCard: document.getElementById('active-submission-card')!,
  activeSubLabel: document.getElementById('active-sub-label')!,
  btnSyncActiveSub: document.getElementById('btn-sync-active-sub') as HTMLButtonElement,

  statTotal: document.getElementById('stat-total')!,
  statEasy: document.getElementById('stat-easy')!,
  statMedium: document.getElementById('stat-medium')!,
  statHard: document.getElementById('stat-hard')!,

  settingAutosync: document.getElementById('setting-autosync') as HTMLInputElement,
  settingReadme: document.getElementById('setting-readme') as HTMLInputElement,
  settingFolder: document.getElementById('setting-folder') as HTMLSelectElement,

  btnClearHistory: document.getElementById('btn-clear-history') as HTMLButtonElement,
  historyList: document.getElementById('history-list')!,
};

let currentState: ExtensionState | null = null;
let cachedRepos: GitHubRepo[] = [];
let activeTabSubmission: { tabId: number; submissionId: string; titleSlug: string } | null = null;

function showError(msg: string | null): void {
  if (!msg) {
    el.errorBanner.classList.add('hidden');
    el.errorBanner.textContent = '';
  } else {
    el.errorBanner.textContent = msg;
    el.errorBanner.classList.remove('hidden');
  }
}

function showInfo(msg: string | null): void {
  if (!msg) {
    el.infoBanner.classList.add('hidden');
    el.infoBanner.textContent = '';
  } else {
    el.infoBanner.textContent = msg;
    el.infoBanner.classList.remove('hidden');
  }
}

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function renderRepoList(filter = ''): void {
  const q = filter.trim().toLowerCase();
  const filtered = q
    ? cachedRepos.filter((r) => r.fullName.toLowerCase().includes(q))
    : cachedRepos;

  el.repoList.innerHTML = '';

  if (filtered.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted empty-state';
    p.textContent = cachedRepos.length === 0 ? 'No repositories loaded.' : 'No matching repositories.';
    el.repoList.appendChild(p);
    return;
  }

  for (const repo of filtered) {
    const row = document.createElement('div');
    row.className = 'repo-item';

    const left = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'repo-item-name';
    nameEl.textContent = repo.fullName;

    const metaEl = document.createElement('div');
    metaEl.className = 'repo-item-meta';
    metaEl.textContent = `${repo.defaultBranch} · ${repo.private ? 'Private' : 'Public'}`;

    left.append(nameEl, metaEl);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = 'Link';
    btn.addEventListener('click', async () => {
      showError(null);
      btn.disabled = true;
      const res = await sendMessage({ type: 'SELECT_REPO', repo });
      btn.disabled = false;
      if (res.ok && res.state) {
        render(res.state);
      } else {
        showError(res.error || 'Failed to link repository.');
      }
    });

    row.append(left, btn);
    el.repoList.appendChild(row);
  }
}

async function loadExistingRepos(): Promise<void> {
  el.repoList.innerHTML = '<p class="muted empty-state">Loading repositories...</p>';
  const res = await sendMessage({ type: 'LIST_REPOS' });
  if (res.ok && res.repos) {
    cachedRepos = res.repos;
    renderRepoList(el.repoSearch.value);
  } else {
    el.repoList.innerHTML = '';
    showError(res.error || 'Failed to load repositories.');
  }
}

function renderHistory(state: ExtensionState): void {
  el.historyList.innerHTML = '';
  if (state.history.length === 0) {
    el.historyList.innerHTML =
      '<p class="muted empty-state">Solve a problem on <a href="https://leetcode.com/problemset/" target="_blank" rel="noopener noreferrer">leetcode.com</a> and click Submit — Accepted solutions will appear here automatically.</p>';
    return;
  }

  for (const item of state.history.slice(0, 25)) {
    const card = document.createElement('div');
    card.className = 'history-item';

    const top = document.createElement('div');
    top.className = 'history-top';

    const title = document.createElement('span');
    title.className = 'history-title';
    title.textContent = `${item.questionFrontendId}. ${item.title}`;
    title.title = item.filePath;

    const diff = document.createElement('span');
    diff.className = `diff-pill diff-${item.difficulty}`;
    diff.textContent = item.difficulty;

    top.append(title, diff);

    const meta = document.createElement('div');
    meta.className = 'history-meta';

    const langName = getLanguageMeta(item.lang).displayName;
    const statsParts = [langName];
    if (item.runtimeDisplay) statsParts.push(item.runtimeDisplay);
    if (item.memoryDisplay) statsParts.push(item.memoryDisplay);
    statsParts.push(formatRelativeTime(item.syncedAt));

    const statsSpan = document.createElement('span');
    statsSpan.textContent = statsParts.join(' · ');

    const commitLink = document.createElement('a');
    commitLink.href = item.commitUrl;
    commitLink.target = '_blank';
    commitLink.rel = 'noopener noreferrer';
    commitLink.textContent = `Commit ${item.commitSha.slice(0, 7)}`;

    meta.append(statsSpan, commitLink);
    card.append(top, meta);
    el.historyList.appendChild(card);
  }
}

function render(state: ExtensionState): void {
  currentState = state;

  const wasInAuthView = !el.authView.classList.contains('hidden');

  el.authView.classList.add('hidden');
  el.repoView.classList.add('hidden');
  el.dashboardView.classList.add('hidden');

  if (wasInAuthView && state.githubToken && state.user) {
    showInfo(null);
  }

  if (!state.githubToken || !state.user) {
    el.statusPill.textContent = 'Disconnected';
    el.statusPill.className = 'status-pill status-idle';
    el.authView.classList.remove('hidden');

    const effectiveClientId = state.oauthClientId || DEFAULT_OAUTH_CLIENT_ID;
    if (effectiveClientId && !el.oauthClientIdInput.value) {
      el.oauthClientIdInput.value = effectiveClientId;
    }
    if (DEFAULT_OAUTH_CLIENT_ID) {
      el.oauthClientIdGroup.classList.add('hidden');
    } else {
      el.oauthClientIdGroup.classList.remove('hidden');
    }

    if (state.deviceFlow.status === 'pending' && state.deviceFlow.userCode) {
      el.oauthSetupBox.classList.add('hidden');
      el.oauthPendingBox.classList.remove('hidden');
      el.deviceUserCode.textContent = state.deviceFlow.userCode;
    } else {
      el.oauthSetupBox.classList.remove('hidden');
      el.oauthPendingBox.classList.add('hidden');
      if (state.deviceFlow.status === 'error' && state.deviceFlow.error) {
        showError(state.deviceFlow.error);
      }
    }
    return;
  }

  if (!state.repo) {
    el.statusPill.textContent = 'Select Repo';
    el.statusPill.className = 'status-pill status-warn';
    el.repoView.classList.remove('hidden');

    el.repoUserAvatar.src = state.user.avatarUrl;
    el.repoUserLogin.textContent = `@${state.user.login}`;
    el.repoCommitEmail.textContent = state.commitEmail || 'Verified GitHub email';
    return;
  }

  el.statusPill.textContent = state.settings.autoSync ? 'Auto-Sync ON' : 'Paused';
  el.statusPill.className = state.settings.autoSync
    ? 'status-pill status-ok'
    : 'status-pill status-warn';
  el.dashboardView.classList.remove('hidden');

  el.dashUserAvatar.src = state.user.avatarUrl;
  el.dashUserLogin.textContent = `@${state.user.login}`;
  el.dashCommitEmail.textContent = state.commitEmail || 'Verified GitHub email';

  el.dashRepoLink.textContent = state.repo.fullName;
  el.dashRepoLink.href = state.repo.htmlUrl;
  el.dashRepoBranch.textContent = state.repo.defaultBranch;
  el.dashRepoVis.textContent = state.repo.private ? 'Private' : 'Public';
  if (state.repo.private) {
    el.privateGraphTip.classList.remove('hidden');
  } else {
    el.privateGraphTip.classList.add('hidden');
  }

  // Count unique solved problems per difficulty from history
  const uniqueProblems = new Map<string, 'Easy' | 'Medium' | 'Hard'>();
  for (const h of state.history) {
    if (!uniqueProblems.has(h.titleSlug)) {
      uniqueProblems.set(h.titleSlug, h.difficulty);
    }
  }
  let easy = 0;
  let medium = 0;
  let hard = 0;
  for (const diff of uniqueProblems.values()) {
    if (diff === 'Easy') easy++;
    else if (diff === 'Medium') medium++;
    else if (diff === 'Hard') hard++;
  }

  el.statTotal.textContent = String(state.history.length);
  el.statEasy.textContent = String(easy);
  el.statMedium.textContent = String(medium);
  el.statHard.textContent = String(hard);

  el.settingAutosync.checked = state.settings.autoSync;
  el.settingReadme.checked = state.settings.includeReadme;
  el.settingFolder.value = state.settings.folderStructure;

  renderHistory(state);
}

function wireEvents(): void {
  el.tabOauth.addEventListener('click', () => {
    el.tabOauth.classList.add('active');
    el.tabPat.classList.remove('active');
    el.panelOauth.classList.remove('hidden');
    el.panelPat.classList.add('hidden');
  });

  el.tabPat.addEventListener('click', () => {
    el.tabPat.classList.add('active');
    el.tabOauth.classList.remove('active');
    el.panelPat.classList.remove('hidden');
    el.panelOauth.classList.add('hidden');
  });

  el.btnStartOauth.addEventListener('click', async () => {
    showError(null);
    showInfo(null);
    const clientId = el.oauthClientIdInput.value.trim();
    if (!clientId) {
      showError('Please paste your GitHub OAuth App Client ID first.');
      return;
    }
    el.btnStartOauth.disabled = true;
    const res = await sendMessage({ type: 'START_DEVICE_FLOW', clientId });
    el.btnStartOauth.disabled = false;
    if (res.ok && res.state) {
      render(res.state);
    } else {
      showError(res.error || 'Could not start GitHub login.');
    }
  });

  el.btnCopyCode.addEventListener('click', async () => {
    const code = el.deviceUserCode.textContent || '';
    await navigator.clipboard.writeText(code);
    el.btnCopyCode.textContent = 'Copied!';
    setTimeout(() => {
      el.btnCopyCode.textContent = 'Copy';
    }, 1500);
  });

  el.btnOpenVerify.addEventListener('click', async () => {
    const url = currentState?.deviceFlow.verificationUri || 'https://github.com/login/device';
    const code = currentState?.deviceFlow.userCode;
    if (code) {
      await navigator.clipboard.writeText(code).catch(() => {});
      showInfo(`Code ${code} copied to clipboard — paste it on GitHub.`);
    }
    await chrome.tabs.create({ url });
  });

  el.btnCancelOauth.addEventListener('click', async () => {
    const res = await sendMessage({ type: 'CANCEL_DEVICE_FLOW' });
    if (res.ok && res.state) {
      showInfo(null);
      render(res.state);
    }
  });

  el.btnLoginPat.addEventListener('click', async () => {
    showError(null);
    showInfo(null);
    const token = el.patInput.value.trim();
    if (!token) {
      showError('Please enter your GitHub Personal Access Token.');
      return;
    }
    el.btnLoginPat.disabled = true;
    const res = await sendMessage({ type: 'LOGIN_WITH_PAT', token });
    el.btnLoginPat.disabled = false;
    if (res.ok && res.state) {
      el.patInput.value = '';
      render(res.state);
    } else {
      showError(res.error || 'Token authentication failed.');
    }
  });

  const handleLogout = async () => {
    showError(null);
    showInfo(null);
    const res = await sendMessage({ type: 'LOGOUT' });
    if (res.ok && res.state) {
      cachedRepos = [];
      render(res.state);
    }
  };
  el.btnLogoutRepo.addEventListener('click', handleLogout);
  el.btnLogoutDash.addEventListener('click', handleLogout);

  el.tabCreateRepo.addEventListener('click', () => {
    el.tabCreateRepo.classList.add('active');
    el.tabExistingRepo.classList.remove('active');
    el.panelCreateRepo.classList.remove('hidden');
    el.panelExistingRepo.classList.add('hidden');
  });

  el.tabExistingRepo.addEventListener('click', () => {
    el.tabExistingRepo.classList.add('active');
    el.tabCreateRepo.classList.remove('active');
    el.panelExistingRepo.classList.remove('hidden');
    el.panelCreateRepo.classList.add('hidden');
    if (cachedRepos.length === 0) {
      void loadExistingRepos();
    }
  });

  el.btnCreateRepo.addEventListener('click', async () => {
    showError(null);
    const name = el.newRepoName.value.trim();
    if (!name) {
      showError('Please enter a repository name.');
      return;
    }
    el.btnCreateRepo.disabled = true;
    const res = await sendMessage({
      type: 'CREATE_REPO',
      name,
      isPrivate: el.newRepoPrivate.checked,
    });
    el.btnCreateRepo.disabled = false;
    if (res.ok && res.state) {
      showInfo(`Created and linked ${res.state.repo?.fullName}!`);
      render(res.state);
    } else {
      showError(res.error || 'Could not create repository.');
    }
  });

  el.btnRefreshRepos.addEventListener('click', () => {
    void loadExistingRepos();
  });

  el.repoSearch.addEventListener('input', () => {
    renderRepoList(el.repoSearch.value);
  });

  el.btnChangeRepo.addEventListener('click', async () => {
    showError(null);
    showInfo(null);
    const res = await sendMessage({ type: 'UNLINK_REPO' });
    if (res.ok && res.state) {
      render(res.state);
    }
  });

  el.settingAutosync.addEventListener('change', async () => {
    const res = await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { autoSync: el.settingAutosync.checked },
    });
    if (res.ok && res.state) render(res.state);
  });

  el.settingReadme.addEventListener('change', async () => {
    const res = await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { includeReadme: el.settingReadme.checked },
    });
    if (res.ok && res.state) render(res.state);
  });

  el.settingFolder.addEventListener('change', async () => {
    const res = await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { folderStructure: el.settingFolder.value as FolderStructure },
    });
    if (res.ok && res.state) render(res.state);
  });

  el.btnClearHistory.addEventListener('click', async () => {
    const res = await sendMessage({ type: 'CLEAR_HISTORY' });
    if (res.ok && res.state) render(res.state);
  });

  el.btnSyncActiveSub.addEventListener('click', async () => {
    if (!activeTabSubmission) return;
    showError(null);
    showInfo(null);
    el.btnSyncActiveSub.disabled = true;
    el.btnSyncActiveSub.textContent = 'Syncing...';
    const res = await sendMessage({
      type: 'SYNC_TAB_SUBMISSION',
      tabId: activeTabSubmission.tabId,
      submissionId: activeTabSubmission.submissionId,
      titleSlug: activeTabSubmission.titleSlug,
    });
    el.btnSyncActiveSub.disabled = false;
    el.btnSyncActiveSub.textContent = 'Sync Now';
    if (res.ok) {
      if (res.skipped) {
        showInfo(res.reason || 'Sync skipped.');
      } else {
        showInfo('Submission synced to GitHub!');
      }
      const stateRes = await sendMessage({ type: 'GET_STATE' });
      if (stateRes.ok && stateRes.state) render(stateRes.state);
    } else {
      showError(res.error || 'Failed to sync current submission.');
    }
  });

  // Automatically update popup UI when background service worker finishes OAuth polling or syncs a problem
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.leetsync_state?.newValue) {
      render(changes.leetsync_state.newValue as ExtensionState);
    }
  });
}

async function detectActiveTabSubmission(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) return;
    const subMatch = tab.url.match(
      /^https:\/\/leetcode\.com\/problems\/([^/?#]+)\/submissions\/(\d+)/,
    );
    if (subMatch) {
      activeTabSubmission = {
        tabId: tab.id,
        titleSlug: subMatch[1],
        submissionId: subMatch[2],
      };
      el.activeSubLabel.textContent = `${subMatch[1]} (#${subMatch[2]})`;
      el.activeSubmissionCard.classList.remove('hidden');
      el.activeProblemBanner.classList.add('hidden');
      return;
    }

    activeTabSubmission = null;
    el.activeSubmissionCard.classList.add('hidden');

    const problemMatch = tab.url.match(/^https:\/\/leetcode\.com\/problems\/([^/?#]+)/);
    if (problemMatch) {
      el.activeProblemBanner.textContent = `Watching ${problemMatch[1]} — submit an Accepted solution to auto-commit.`;
      el.activeProblemBanner.classList.remove('hidden');
    } else {
      el.activeProblemBanner.classList.add('hidden');
    }
  } catch {
    el.activeSubmissionCard.classList.add('hidden');
    el.activeProblemBanner.classList.add('hidden');
  }
}

async function init(): Promise<void> {
  wireEvents();
  const res = await sendMessage({ type: 'GET_STATE' });
  if (res.ok && res.state) {
    render(res.state);
    await detectActiveTabSubmission();
  } else {
    showError(res.error || 'Failed to load extension state.');
  }
}

void init();
