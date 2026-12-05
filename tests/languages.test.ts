import assert from 'node:assert/strict';
import test from 'node:test';
import { getLanguageMeta } from '../src/utils/languages.ts';

test('maps common LeetCode language slugs to file extensions', () => {
  assert.deepEqual(getLanguageMeta('python3'), { extension: 'py', displayName: 'Python3' });
  assert.deepEqual(getLanguageMeta('cpp'), { extension: 'cpp', displayName: 'C++' });
  assert.deepEqual(getLanguageMeta('typescript'), { extension: 'ts', displayName: 'TypeScript' });
  assert.deepEqual(getLanguageMeta('golang'), { extension: 'go', displayName: 'Go' });
  assert.deepEqual(getLanguageMeta('mysql'), { extension: 'sql', displayName: 'MySQL' });
});

test('handles unknown languages safely', () => {
  assert.deepEqual(getLanguageMeta('Zig'), { extension: 'zig', displayName: 'Zig' });
});
