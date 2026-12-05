import type { GitHubRepo, GitHubUser } from '../types/index.js';

const GITHUB_API = 'https://api.github.com';

interface RawGitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  email: string | null;
  html_url: string;
}

interface RawGitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

interface RawGitHubRepo {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  default_branch: string;
  private: boolean;
  html_url: string;
  permissions?: { push?: boolean };
}

export interface CommitFileInput {
  path: string;
  content: string;
}

export interface CommitResult {
  commitSha: string;
  commitUrl: string;
}

export class GitHubApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

async function githubRequest<T>(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    cache: 'no-store',
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `GitHub API error (${response.status})`;
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody.message) {
        message = `${errBody.message} (${response.status})`;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new GitHubApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function mapGitHubUser(raw: RawGitHubUser): GitHubUser {
  return {
    id: raw.id,
    login: raw.login,
    name: raw.name,
    avatarUrl: raw.avatar_url,
    email: raw.email,
    htmlUrl: raw.html_url,
  };
}

export function mapGitHubRepo(raw: RawGitHubRepo): GitHubRepo {
  return {
    id: raw.id,
    name: raw.name,
    fullName: raw.full_name,
    owner: raw.owner.login,
    defaultBranch: raw.default_branch || 'main',
    private: raw.private,
    htmlUrl: raw.html_url,
  };
}

export function buildNoReplyEmail(user: Pick<GitHubUser, 'id' | 'login'>): string {
  return `${user.id}+${user.login}@users.noreply.github.com`;
}

export async function fetchAuthenticatedUser(token: string): Promise<{
  user: GitHubUser;
  commitEmail: string;
}> {
  const rawUser = await githubRequest<RawGitHubUser>(token, '/user');
  const user = mapGitHubUser(rawUser);

  let commitEmail = user.email || buildNoReplyEmail(user);
  try {
    const emails = await githubRequest<RawGitHubEmail[]>(token, '/user/emails');
    const primaryVerified = emails.find((e) => e.primary && e.verified);
    const anyVerified = emails.find((e) => e.verified);
    if (primaryVerified) {
      commitEmail = primaryVerified.email;
    } else if (anyVerified) {
      commitEmail = anyVerified.email;
    }
  } catch {
    // Fine-grained PATs or tokens without user:email still get a valid noreply email
    commitEmail = user.email || buildNoReplyEmail(user);
  }

  return { user, commitEmail };
}

export async function listUserRepos(token: string): Promise<GitHubRepo[]> {
  const repos = await githubRequest<RawGitHubRepo[]>(
    token,
    '/user/repos?affiliation=owner,collaborator&sort=updated&per_page=100',
  );
  return repos
    .filter((r) => !r.permissions || r.permissions.push !== false)
    .map(mapGitHubRepo);
}

export async function createUserRepo(
  token: string,
  name: string,
  isPrivate: boolean,
  description = 'My accepted LeetCode solutions synced automatically via LeetCode Sync.',
): Promise<GitHubRepo> {
  const raw = await githubRequest<RawGitHubRepo>(token, '/user/repos', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim(),
      private: isPrivate,
      description,
      auto_init: true,
    }),
  });
  return mapGitHubRepo(raw);
}

export function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Commits one or more files in a single atomic commit onto `repo.defaultBranch`.
 * Using the user's verified GitHub email + default branch guarantees the commit
 * counts toward the GitHub contribution graph.
 */
export async function commitFilesAtomically(params: {
  token: string;
  repo: GitHubRepo;
  user: GitHubUser;
  commitEmail: string;
  message: string;
  files: CommitFileInput[];
}): Promise<CommitResult> {
  const { token, repo, user, commitEmail, message, files } = params;
  const branch = repo.defaultBranch || 'main';
  const basePath = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const authorIdentity = {
    name: user.name || user.login,
    email: commitEmail || buildNoReplyEmail(user),
    date: new Date().toISOString(),
  };

  let baseCommitSha: string | null = null;
  try {
    const ref = await githubRequest<{ object: { sha: string } }>(
      token,
      `${basePath}/git/ref/heads/${encodeURIComponent(branch)}`,
    );
    baseCommitSha = ref.object.sha;
  } catch (err) {
    if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
      baseCommitSha = null;
    } else {
      throw err;
    }
  }

  // Empty repository fallback: Contents API initializes the default branch on first PUT
  if (!baseCommitSha) {
    let lastSha = '';
    let lastUrl = repo.htmlUrl;
    for (const file of files) {
      const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
      const res = await githubRequest<{ commit: { sha: string; html_url: string } }>(
        token,
        `${basePath}/contents/${encodedPath}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            message,
            content: toBase64Utf8(file.content),
            branch,
            author: {
              name: authorIdentity.name,
              email: authorIdentity.email,
            },
            committer: {
              name: authorIdentity.name,
              email: authorIdentity.email,
            },
          }),
        },
      );
      lastSha = res.commit.sha;
      lastUrl = res.commit.html_url || `${repo.htmlUrl}/commit/${lastSha}`;
    }
    return { commitSha: lastSha, commitUrl: lastUrl };
  }

  const baseCommitPath = `${basePath}/git/commits`;
  const maxAttempts = 3;
  let currentHeadSha = baseCommitSha;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      const ref = await githubRequest<{ object: { sha: string } }>(
        token,
        `${basePath}/git/ref/heads/${encodeURIComponent(branch)}`,
      );
      currentHeadSha = ref.object.sha;
    }

    const baseCommit = await githubRequest<{ tree: { sha: string } }>(
      token,
      `${baseCommitPath}/${currentHeadSha}`,
    );

    const treeEntries = await Promise.all(
      files.map(async (file) => {
        const blob = await githubRequest<{ sha: string }>(token, `${basePath}/git/blobs`, {
          method: 'POST',
          body: JSON.stringify({
            content: file.content,
            encoding: 'utf-8',
          }),
        });
        return {
          path: file.path,
          mode: '100644' as const,
          type: 'blob' as const,
          sha: blob.sha,
        };
      }),
    );

    const newTree = await githubRequest<{ sha: string }>(token, `${basePath}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseCommit.tree.sha,
        tree: treeEntries,
      }),
    });

    const newCommit = await githubRequest<{ sha: string; html_url: string }>(
      token,
      baseCommitPath,
      {
        method: 'POST',
        body: JSON.stringify({
          message,
          tree: newTree.sha,
          parents: [currentHeadSha],
          author: authorIdentity,
          committer: authorIdentity,
        }),
      },
    );

    try {
      await githubRequest(
        token,
        `${basePath}/git/refs/heads/${encodeURIComponent(branch)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            sha: newCommit.sha,
            force: false,
          }),
        },
      );

      return {
        commitSha: newCommit.sha,
        commitUrl: newCommit.html_url || `${repo.htmlUrl}/commit/${newCommit.sha}`,
      };
    } catch (err) {
      const isFastForwardConflict =
        err instanceof GitHubApiError &&
        err.status === 422 &&
        attempt < maxAttempts;
      if (!isFastForwardConflict) {
        throw err;
      }
    }
  }

  throw new GitHubApiError('Update is not a fast forward after retries.', 422);
}
