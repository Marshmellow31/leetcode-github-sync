import type { FolderStructure, LeetCodeSubmissionPayload } from '../types/index.js';
import { getLanguageMeta } from './languages.js';

export function padQuestionId(frontendId: string, width = 4): string {
  const trimmed = frontendId.trim();
  if (/^\d+$/.test(trimmed)) {
    return trimmed.padStart(width, '0');
  }
  // Handle special IDs (e.g. LCP or interview questions) safely
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '-');
}

export function buildProblemFolder(
  submission: Pick<LeetCodeSubmissionPayload, 'questionFrontendId' | 'titleSlug' | 'difficulty'>,
  structure: FolderStructure,
): string {
  const paddedId = padQuestionId(submission.questionFrontendId);
  const baseName = `${paddedId}-${submission.titleSlug}`;
  if (structure === 'difficulty') {
    return `${submission.difficulty}/${baseName}`;
  }
  return baseName;
}

export function buildSolutionFilePath(
  submission: Pick<LeetCodeSubmissionPayload, 'questionFrontendId' | 'titleSlug' | 'difficulty' | 'lang'>,
  structure: FolderStructure,
): string {
  const folder = buildProblemFolder(submission, structure);
  const paddedId = padQuestionId(submission.questionFrontendId);
  const { extension } = getLanguageMeta(submission.lang);
  return `${folder}/${paddedId}-${submission.titleSlug}.${extension}`;
}

export function buildReadmeFilePath(
  submission: Pick<LeetCodeSubmissionPayload, 'questionFrontendId' | 'titleSlug' | 'difficulty'>,
  structure: FolderStructure,
): string {
  const folder = buildProblemFolder(submission, structure);
  return `${folder}/README.md`;
}

export function buildCommitMessage(submission: LeetCodeSubmissionPayload): string {
  const prefix = `${submission.questionFrontendId}. ${submission.title}`;
  const metrics: string[] = [];

  if (submission.runtimeDisplay) {
    const pct =
      typeof submission.runtimePercentile === 'number'
        ? ` (${submission.runtimePercentile.toFixed(2)}%)`
        : '';
    metrics.push(`Time: ${submission.runtimeDisplay}${pct}`);
  }

  if (submission.memoryDisplay) {
    const pct =
      typeof submission.memoryPercentile === 'number'
        ? ` (${submission.memoryPercentile.toFixed(2)}%)`
        : '';
    metrics.push(`Memory: ${submission.memoryDisplay}${pct}`);
  }

  if (metrics.length > 0) {
    return `${metrics.join(' | ')} - ${prefix} [LeetSync]`;
  }

  return `Solve ${prefix} (${submission.difficulty}) [LeetSync]`;
}

export function buildProblemReadme(submission: LeetCodeSubmissionPayload): string {
  const problemUrl = `https://leetcode.com/problems/${submission.titleSlug}/`;
  const difficultyBadgeColor =
    submission.difficulty === 'Easy'
      ? 'brightgreen'
      : submission.difficulty === 'Medium'
        ? 'orange'
        : 'red';

  const tagsLine =
    submission.topicTags.length > 0
      ? `\n**Topics:** ${submission.topicTags.map((t) => `\`${t.name}\``).join(', ')}\n`
      : '';

  const statsLines: string[] = [];
  if (submission.runtimeDisplay) {
    const pct =
      typeof submission.runtimePercentile === 'number'
        ? ` (Beats ${submission.runtimePercentile.toFixed(2)}%)`
        : '';
    statsLines.push(`- **Runtime:** ${submission.runtimeDisplay}${pct}`);
  }
  if (submission.memoryDisplay) {
    const pct =
      typeof submission.memoryPercentile === 'number'
        ? ` (Beats ${submission.memoryPercentile.toFixed(2)}%)`
        : '';
    statsLines.push(`- **Memory:** ${submission.memoryDisplay}${pct}`);
  }

  const { displayName } = getLanguageMeta(submission.lang);
  statsLines.push(`- **Language:** ${submission.langVerbose || displayName}`);

  const descriptionSection = submission.contentHtml?.trim()
    ? `\n---\n\n${submission.contentHtml.trim()}\n`
    : '';

  return [
    `# [${submission.questionFrontendId}. ${submission.title}](${problemUrl})`,
    '',
    `![Difficulty: ${submission.difficulty}](https://img.shields.io/badge/Difficulty-${submission.difficulty}-${difficultyBadgeColor})`,
    tagsLine.trimEnd(),
    '',
    '## Latest Submission',
    '',
    ...statsLines,
    descriptionSection,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trimEnd() + '\n';
}
