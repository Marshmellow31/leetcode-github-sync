import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNoReplyEmail,
  commitFilesAtomically,
  fetchAuthenticatedUser,
  toBase64Utf8,
} from '../src/services/github-api.ts';
import type { GitHubRepo, GitHubUser } from '../src/types/index.ts';

const mockUser: GitHubUser = {
  id: 42,
  login: 'octocat',
  name: 'The Octocat',
  avatarUrl: 'https://avatars.githubusercontent.com/u/42',
  email: null,
  htmlUrl: 'https://github.com/octocat',
};

const mockRepo: GitHubRepo = {
  id: 101,
  name: 'leetcode-solutions',
  fullName: 'octocat/leetcode-solutions',
  owner: 'octocat',
  defaultBranch: 'main',
  private: false,
  htmlUrl: 'https://github.com/octocat/leetcode-solutions',
};

test('fetchAuthenticatedUser resolves primary verified email', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith('/user')) {
      return new Response(
        JSON.stringify({
          id: 42,
          login: 'octocat',
          name: 'The Octocat',
          avatar_url: 'https://avatars.githubusercontent.com/u/42',
          email: null,
          html_url: 'https://github.com/octocat',
        }),
        { status: 200 },
      );
    }
    if (u.endsWith('/user/emails')) {
      return new Response(
        JSON.stringify([
          { email: 'unverified@example.com', primary: false, verified: false },
          { email: 'verified-primary@example.com', primary: true, verified: true },
        ]),
        { status: 200 },
      );
    }
    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await fetchAuthenticatedUser('test-token');
    assert.equal(res.user.login, 'octocat');
    assert.equal(res.commitEmail, 'verified-primary@example.com');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('commitFilesAtomically creates blobs, tree, commit with verified email, and updates default branch ref', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: u, method, body });

    if (u.endsWith('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ object: { sha: 'base-commit-sha' } }), { status: 200 });
    }
    if (u.endsWith('/git/commits/base-commit-sha')) {
      return new Response(JSON.stringify({ tree: { sha: 'base-tree-sha' } }), { status: 200 });
    }
    if (u.endsWith('/git/blobs')) {
      return new Response(JSON.stringify({ sha: `blob-${calls.length}` }), { status: 201 });
    }
    if (u.endsWith('/git/trees')) {
      return new Response(JSON.stringify({ sha: 'new-tree-sha' }), { status: 201 });
    }
    if (u.endsWith('/git/commits')) {
      return new Response(
        JSON.stringify({
          sha: 'new-commit-sha',
          html_url: 'https://github.com/octocat/leetcode-solutions/commit/new-commit-sha',
        }),
        { status: 201 },
      );
    }
    if (u.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), { status: 200 });
    }
    return new Response('Unexpected request', { status: 500 });
  }) as typeof fetch;

  try {
    const result = await commitFilesAtomically({
      token: 'ghp_test',
      repo: mockRepo,
      user: mockUser,
      commitEmail: buildNoReplyEmail(mockUser),
      message: 'Solve 1. Two Sum',
      files: [
        { path: '0001-two-sum/0001-two-sum.py', content: 'class Solution: pass' },
        { path: '0001-two-sum/README.md', content: '# 1. Two Sum' },
      ],
    });

    assert.equal(result.commitSha, 'new-commit-sha');
    const commitCall = calls.find((c) => c.url.endsWith('/git/commits') && c.method === 'POST');
    if (!commitCall) {
      assert.fail('Expected POST /git/commits call');
    }
    const commitBody = commitCall.body as {
      author: { email: string; name: string };
      parents: string[];
    };
    assert.equal(commitBody.author.email, '42+octocat@users.noreply.github.com');
    assert.deepEqual(commitBody.parents, ['base-commit-sha']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('commitFilesAtomically falls back to Contents API when repo is empty', async () => {
  const originalFetch = globalThis.fetch;
  const putPaths: string[] = [];

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';

    if (u.endsWith('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 });
    }
    if (u.includes('/contents/') && method === 'PUT') {
      putPaths.push(u);
      return new Response(
        JSON.stringify({
          commit: {
            sha: 'init-commit-sha',
            html_url: 'https://github.com/octocat/leetcode-solutions/commit/init-commit-sha',
          },
        }),
        { status: 201 },
      );
    }
    return new Response('Unexpected', { status: 500 });
  }) as typeof fetch;

  try {
    const result = await commitFilesAtomically({
      token: 'ghp_test',
      repo: mockRepo,
      user: mockUser,
      commitEmail: 'verified@example.com',
      message: 'Init Two Sum',
      files: [
        { path: '0001-two-sum/0001-two-sum.py', content: 'print(1)' },
        { path: '0001-two-sum/README.md', content: '# Two Sum' },
      ],
    });

    assert.equal(result.commitSha, 'init-commit-sha');
    assert.equal(putPaths.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('commitFilesAtomically retries with fresh ref when PATCH returns 422 non-fast-forward', async () => {
  const originalFetch = globalThis.fetch;
  let refReads = 0;
  let patchAttempts = 0;

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';

    if (u.endsWith('/git/ref/heads/main') && method === 'GET') {
      refReads++;
      const sha = refReads === 1 ? 'stale-sha' : 'fresh-sha';
      return new Response(JSON.stringify({ object: { sha } }), { status: 200 });
    }
    if (u.includes('/git/commits/') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'tree-sha' } }), { status: 200 });
    }
    if (u.endsWith('/git/blobs')) {
      return new Response(JSON.stringify({ sha: 'blob-sha' }), { status: 201 });
    }
    if (u.endsWith('/git/trees')) {
      return new Response(JSON.stringify({ sha: 'new-tree-sha' }), { status: 201 });
    }
    if (u.endsWith('/git/commits') && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { parents: string[] };
      return new Response(
        JSON.stringify({
          sha: `commit-on-${body.parents[0]}`,
          html_url: `https://github.com/octocat/leetcode-solutions/commit/commit-on-${body.parents[0]}`,
        }),
        { status: 201 },
      );
    }
    if (u.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      patchAttempts++;
      if (patchAttempts === 1) {
        return new Response(JSON.stringify({ message: 'Update is not a fast forward' }), {
          status: 422,
        });
      }
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), { status: 200 });
    }
    return new Response('Unexpected', { status: 500 });
  }) as typeof fetch;

  try {
    const result = await commitFilesAtomically({
      token: 'ghp_test',
      repo: mockRepo,
      user: mockUser,
      commitEmail: 'verified@example.com',
      message: 'Retry test',
      files: [{ path: '0001-two-sum/0001-two-sum.py', content: 'print(1)' }],
    });

    assert.equal(patchAttempts, 2);
    assert.equal(refReads, 2);
    assert.equal(result.commitSha, 'commit-on-fresh-sha');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('toBase64Utf8 encodes non-ASCII Unicode and emoji characters safely', () => {
  const input = '// 🚀 解法: O(n) time';
  const encoded = toBase64Utf8(input);
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  assert.equal(decoded, input);
});
