import assert from 'node:assert/strict';
import test from 'node:test';
import type { LeetCodeSubmissionPayload } from '../src/types/index.ts';
import {
  buildCommitMessage,
  buildProblemReadme,
  buildReadmeFilePath,
  buildSolutionFilePath,
  padQuestionId,
} from '../src/utils/formatter.ts';

const sampleSubmission: LeetCodeSubmissionPayload = {
  submissionId: '123456',
  questionId: '1',
  questionFrontendId: '1',
  title: 'Two Sum',
  titleSlug: 'two-sum',
  difficulty: 'Easy',
  contentHtml: '<p>Given an array of integers <code>nums</code>...</p>',
  topicTags: [
    { name: 'Array', slug: 'array' },
    { name: 'Hash Table', slug: 'hash-table' },
  ],
  code: 'class Solution:\n    def twoSum(self, nums, target):\n        pass\n',
  lang: 'python3',
  langVerbose: 'Python3',
  runtimeDisplay: '3 ms',
  runtimePercentile: 94.56,
  memoryDisplay: '17.8 MB',
  memoryPercentile: 62.11,
};

test('pads numeric question IDs to 4 digits and preserves special IDs', () => {
  assert.equal(padQuestionId('1'), '0001');
  assert.equal(padQuestionId('217'), '0217');
  assert.equal(padQuestionId('1234'), '1234');
  assert.equal(padQuestionId('LCP 01'), 'LCP-01');
});

test('builds flat and difficulty-grouped file paths', () => {
  assert.equal(
    buildSolutionFilePath(sampleSubmission, 'flat'),
    '0001-two-sum/0001-two-sum.py',
  );
  assert.equal(
    buildReadmeFilePath(sampleSubmission, 'flat'),
    '0001-two-sum/README.md',
  );
  assert.equal(
    buildSolutionFilePath(sampleSubmission, 'difficulty'),
    'Easy/0001-two-sum/0001-two-sum.py',
  );
  assert.equal(
    buildReadmeFilePath(sampleSubmission, 'difficulty'),
    'Easy/0001-two-sum/README.md',
  );
});

test('formats commit message with runtime and memory metrics', () => {
  assert.equal(
    buildCommitMessage(sampleSubmission),
    'Time: 3 ms (94.56%) | Memory: 17.8 MB (62.11%) - 1. Two Sum [LeetSync]',
  );
});

test('builds markdown README with title link, badge, topics, and stats', () => {
  const md = buildProblemReadme(sampleSubmission);
  assert.match(md, /^# \[1\. Two Sum\]\(https:\/\/leetcode\.com\/problems\/two-sum\/\)/);
  assert.match(md, /Difficulty-Easy-brightgreen/);
  assert.match(md, /`Array`, `Hash Table`/);
  assert.match(md, /\*\*Runtime:\*\* 3 ms \(Beats 94\.56%\)/);
  assert.match(md, /Given an array of integers/);
});
