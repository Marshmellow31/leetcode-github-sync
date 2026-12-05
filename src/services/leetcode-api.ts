import type { Difficulty, TopicTag } from '../types/index.js';

export interface QuestionMetadata {
  questionId: string;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  contentHtml: string;
  topicTags: TopicTag[];
}

export interface SubmissionGraphqlDetails {
  code: string;
  statusCode?: number;
  titleSlug?: string;
  lang: string;
  langVerbose?: string;
  runtimeDisplay?: string;
  runtimePercentile?: number | null;
  memoryDisplay?: string;
  memoryPercentile?: number | null;
  timestamp?: number;
}

function getCsrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function leetcodeGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const csrf = getCsrfToken();
  const response = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? { 'x-csrftoken': csrf } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`LeetCode GraphQL error (${response.status})`);
  }

  const json = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '));
  }
  if (!json.data) {
    throw new Error('Empty response from LeetCode GraphQL');
  }
  return json.data;
}

export async function fetchQuestionMetadata(titleSlug: string): Promise<QuestionMetadata> {
  const query = `
    query questionData($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionId
        questionFrontendId
        title
        titleSlug
        difficulty
        content
        topicTags {
          name
          slug
        }
      }
    }
  `;

  const data = await leetcodeGraphql<{
    question: {
      questionId: string;
      questionFrontendId: string;
      title: string;
      titleSlug: string;
      difficulty: Difficulty;
      content: string | null;
      topicTags: TopicTag[] | null;
    } | null;
  }>(query, { titleSlug });

  if (!data.question) {
    throw new Error(`Problem metadata not found for "${titleSlug}"`);
  }

  return {
    questionId: String(data.question.questionId),
    questionFrontendId: String(data.question.questionFrontendId || data.question.questionId),
    title: data.question.title,
    titleSlug: data.question.titleSlug,
    difficulty: data.question.difficulty || 'Medium',
    contentHtml: data.question.content || '',
    topicTags: data.question.topicTags ?? [],
  };
}

interface RawSubmissionDetails {
  statusCode?: number;
  runtimeDisplay?: string;
  runtimePercentile?: number | null;
  memoryDisplay?: string;
  memoryPercentile?: number | null;
  code?: string;
  timestamp?: number;
  lang?: { name?: string; verboseName?: string } | null;
  question?: { titleSlug?: string } | null;
}

export async function fetchSubmissionDetails(
  submissionId: string,
): Promise<SubmissionGraphqlDetails | null> {
  const numericId = Number(submissionId);
  if (!Number.isFinite(numericId)) {
    return null;
  }

  const fullQuery = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        statusCode
        runtimeDisplay
        runtimePercentile
        memoryDisplay
        memoryPercentile
        code
        timestamp
        lang {
          name
          verboseName
        }
        question {
          titleSlug
        }
      }
    }
  `;

  const minimalQuery = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        statusCode
        code
        timestamp
        lang {
          name
          verboseName
        }
        question {
          titleSlug
        }
      }
    }
  `;

  for (const query of [fullQuery, minimalQuery]) {
    try {
      const data = await leetcodeGraphql<{
        submissionDetails: RawSubmissionDetails | null;
      }>(query, { submissionId: numericId });

      const details = data.submissionDetails;
      if (!details || !details.code) {
        continue;
      }

      return {
        code: details.code,
        statusCode: details.statusCode,
        titleSlug: details.question?.titleSlug,
        lang: details.lang?.name || '',
        langVerbose: details.lang?.verboseName,
        runtimeDisplay: details.runtimeDisplay,
        runtimePercentile: details.runtimePercentile ?? null,
        memoryDisplay: details.memoryDisplay,
        memoryPercentile: details.memoryPercentile ?? null,
        timestamp: details.timestamp,
      };
    } catch {
      // Try minimal fallback query if any optional field is unavailable
    }
  }

  return null;
}
