export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export type FolderStructure = 'flat' | 'difficulty';

export type AuthMethod = 'oauth_device' | 'pat';

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatarUrl: string;
  email: string | null;
  htmlUrl: string;
}

export interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  defaultBranch: string;
  private: boolean;
  htmlUrl: string;
}

export interface SyncSettings {
  autoSync: boolean;
  folderStructure: FolderStructure;
  includeReadme: boolean;
}

export interface TopicTag {
  name: string;
  slug: string;
}

export interface LeetCodeSubmissionPayload {
  submissionId: string;
  questionId: string;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  contentHtml: string;
  topicTags: TopicTag[];
  code: string;
  lang: string;
  langVerbose?: string;
  runtimeDisplay?: string;
  runtimePercentile?: number | null;
  memoryDisplay?: string;
  memoryPercentile?: number | null;
  timestamp?: number;
}

export interface SyncRecord {
  submissionId: string;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  lang: string;
  commitSha: string;
  commitUrl: string;
  repoFullName: string;
  filePath: string;
  runtimeDisplay?: string;
  memoryDisplay?: string;
  syncedAt: number;
}

export interface DeviceFlowState {
  status: 'idle' | 'pending' | 'success' | 'error';
  userCode?: string;
  verificationUri?: string;
  expiresAt?: number;
  error?: string;
}

export interface ExtensionState {
  githubToken: string | null;
  authMethod: AuthMethod | null;
  oauthClientId: string;
  user: GitHubUser | null;
  commitEmail: string | null;
  repo: GitHubRepo | null;
  settings: SyncSettings;
  history: SyncRecord[];
  syncedSubmissionIds: string[];
  deviceFlow: DeviceFlowState;
}

export type RuntimeMessage =
  | { type: 'GET_STATE' }
  | { type: 'SAVE_OAUTH_CLIENT_ID'; clientId: string }
  | { type: 'START_DEVICE_FLOW'; clientId: string }
  | { type: 'CANCEL_DEVICE_FLOW' }
  | { type: 'LOGIN_WITH_PAT'; token: string }
  | { type: 'LOGOUT' }
  | { type: 'LIST_REPOS' }
  | { type: 'SELECT_REPO'; repo: GitHubRepo }
  | { type: 'CREATE_REPO'; name: string; isPrivate: boolean; description?: string }
  | { type: 'UNLINK_REPO' }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<SyncSettings> }
  | { type: 'SUBMISSION_ACCEPTED'; payload: LeetCodeSubmissionPayload }
  | { type: 'SYNC_TAB_SUBMISSION'; tabId: number; submissionId: string; titleSlug: string }
  | { type: 'CLEAR_HISTORY' };
