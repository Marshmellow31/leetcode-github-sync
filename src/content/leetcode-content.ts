import { fetchQuestionMetadata, fetchSubmissionDetails } from '../services/leetcode-api.js';
import type { LeetCodeSubmissionPayload, RuntimeMessage } from '../types/index.js';
import type {
  CapturedSubmitPayload,
  SubmissionCheckPayload,
} from '../injected/fetch-interceptor.js';

const CHANNEL_SOURCE = 'LEETSYNC_MAIN_WORLD';

interface MainWorldMessage {
  source?: string;
  type?: string;
  payload?: {
    submissionId: string;
    slug: string;
    checkData: SubmissionCheckPayload;
    submitData?: CapturedSubmitPayload;
  };
}

interface ContentCommandMessage {
  type?: string;
  submissionId?: string;
  titleSlug?: string;
  manual?: boolean;
}

interface SyncResponse {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  commitUrl?: string;
  repoFullName?: string;
  error?: string;
}

const processedIds = new Set<string>();

function showToast(options: {
  title: string;
  subtitle?: string;
  variant: 'loading' | 'success' | 'info' | 'error';
  linkUrl?: string;
  linkLabel?: string;
  durationMs?: number;
}): void {
  const existing = document.getElementById('leetsync-toast-host');
  if (existing) {
    existing.remove();
  }

  const host = document.createElement('div');
  host.id = 'leetsync-toast-host';
  const shadow = host.attachShadow({ mode: 'open' });

  const accentMap = {
    loading: '#58a6ff',
    success: '#2ea043',
    info: '#d29922',
    error: '#f85149',
  };
  const accent = accentMap[options.variant];

  shadow.innerHTML = `
    <style>
      .toast {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483647;
        min-width: 280px;
        max-width: 360px;
        background: #0d1117;
        color: #f0f6fc;
        border: 1px solid #30363d;
        border-left: 4px solid ${accent};
        border-radius: 10px;
        padding: 12px 14px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        line-height: 1.45;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .title {
        font-weight: 600;
        color: #f0f6fc;
      }
      .close {
        background: transparent;
        border: none;
        color: #8b949e;
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
        padding: 0 2px;
      }
      .close:hover {
        color: #f0f6fc;
      }
      .subtitle {
        color: #8b949e;
        font-size: 12px;
      }
      .link {
        margin-top: 4px;
        display: inline-block;
        color: #58a6ff;
        text-decoration: none;
        font-weight: 500;
        font-size: 12px;
      }
      .link:hover {
        text-decoration: underline;
      }
    </style>
    <div class="toast" role="status">
      <div class="header">
        <span class="title"></span>
        <button class="close" aria-label="Close">&times;</button>
      </div>
      <div class="subtitle"></div>
    </div>
  `;

  const toastEl = shadow.querySelector('.toast')!;
  const titleEl = shadow.querySelector('.title')!;
  const subtitleEl = shadow.querySelector('.subtitle')!;
  const closeBtn = shadow.querySelector('.close')!;

  titleEl.textContent = options.title;
  if (options.subtitle) {
    subtitleEl.textContent = options.subtitle;
  } else {
    subtitleEl.remove();
  }

  if (options.linkUrl && options.linkLabel) {
    const anchor = document.createElement('a');
    anchor.className = 'link';
    anchor.href = options.linkUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = options.linkLabel;
    toastEl.appendChild(anchor);
  }

  closeBtn.addEventListener('click', () => host.remove());
  document.documentElement.appendChild(host);

  if (options.durationMs && options.durationMs > 0) {
    setTimeout(() => {
      if (host.isConnected) {
        host.remove();
      }
    }, options.durationMs);
  }
}

function getSlugFromPath(): string {
  const match = window.location.pathname.match(/^\/problems\/([^/]+)/);
  return match ? match[1] : '';
}

function formatMemoryFromBytes(bytes?: number): string | undefined {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return undefined;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function submitToBackground(payload: LeetCodeSubmissionPayload): Promise<SyncResponse> {
  const message: RuntimeMessage = {
    type: 'SUBMISSION_ACCEPTED',
    payload,
  };
  return (await chrome.runtime.sendMessage(message)) as SyncResponse;
}

function showSyncOutcomeToast(
  payload: LeetCodeSubmissionPayload,
  response: SyncResponse,
): void {
  if (response?.ok) {
    if (response.skipped) {
      showToast({
        title: `${payload.questionFrontendId}. ${payload.title}`,
        subtitle: response.reason || 'Sync skipped.',
        variant: 'info',
        durationMs: 4500,
      });
    } else {
      showToast({
        title: `Committed: ${payload.questionFrontendId}. ${payload.title}`,
        subtitle: response.repoFullName
          ? `Pushed to ${response.repoFullName}`
          : 'Committed to GitHub',
        variant: 'success',
        linkUrl: response.commitUrl,
        linkLabel: 'View Commit on GitHub ->',
        durationMs: 7000,
      });
    }
  } else {
    showToast({
      title: 'LeetCode Sync Failed',
      subtitle: response?.error || 'Open the extension popup to connect GitHub.',
      variant: 'error',
      durationMs: 7000,
    });
  }
}

async function handleAcceptedSubmission(
  data: NonNullable<MainWorldMessage['payload']>,
): Promise<void> {
  const { submissionId, slug: rawSlug, checkData, submitData } = data;
  if (processedIds.has(submissionId)) {
    return;
  }
  processedIds.add(submissionId);

  const titleSlug = rawSlug || getSlugFromPath();
  if (!titleSlug) {
    return;
  }

  showToast({
    title: 'LeetCode Sync',
    subtitle: `Accepted! Preparing commit for ${titleSlug}...`,
    variant: 'loading',
  });

  try {
    const [questionMeta, graphqlDetails] = await Promise.all([
      fetchQuestionMetadata(titleSlug),
      fetchSubmissionDetails(submissionId),
    ]);

    const code =
      graphqlDetails?.code || checkData.typed_code || submitData?.typedCode || '';

    if (!code) {
      processedIds.delete(submissionId);
      showToast({
        title: 'LeetCode Sync',
        subtitle: 'Accepted, but could not extract submitted code.',
        variant: 'error',
        durationMs: 6000,
      });
      return;
    }

    const lang = graphqlDetails?.lang || checkData.lang || submitData?.lang || 'txt';

    const payload: LeetCodeSubmissionPayload = {
      submissionId,
      questionId: questionMeta.questionId,
      questionFrontendId: questionMeta.questionFrontendId,
      title: questionMeta.title,
      titleSlug: questionMeta.titleSlug,
      difficulty: questionMeta.difficulty,
      contentHtml: questionMeta.contentHtml,
      topicTags: questionMeta.topicTags,
      code,
      lang,
      langVerbose: graphqlDetails?.langVerbose,
      runtimeDisplay: graphqlDetails?.runtimeDisplay || checkData.status_runtime,
      runtimePercentile:
        graphqlDetails?.runtimePercentile ?? checkData.runtime_percentile ?? null,
      memoryDisplay:
        graphqlDetails?.memoryDisplay ||
        checkData.status_memory ||
        formatMemoryFromBytes((checkData as { memory?: number }).memory),
      memoryPercentile:
        graphqlDetails?.memoryPercentile ?? checkData.memory_percentile ?? null,
      timestamp: graphqlDetails?.timestamp ?? Math.floor(Date.now() / 1000),
    };

    const response = await submitToBackground(payload);
    showSyncOutcomeToast(payload, response);
  } catch (err) {
    processedIds.delete(submissionId);
    const errorMsg = err instanceof Error ? err.message : 'Unexpected sync error';
    showToast({
      title: 'LeetCode Sync Failed',
      subtitle: errorMsg,
      variant: 'error',
      durationMs: 7000,
    });
  }
}

async function handleCheckSubmissionById(
  submissionId: string,
  hintSlug?: string,
  manual = false,
): Promise<SyncResponse> {
  if (!manual && processedIds.has(submissionId)) {
    return { ok: true, skipped: true, reason: 'Already handled.' };
  }

  const graphqlDetails = await fetchSubmissionDetails(submissionId);
  if (!graphqlDetails || !graphqlDetails.code) {
    if (manual) {
      return {
        ok: false,
        error: 'Could not load submission details from LeetCode. Make sure you are signed in to LeetCode.',
      };
    }
    return { ok: true, skipped: true, reason: 'Pending submission details.' };
  }

  // statusCode 10 = Accepted on LeetCode
  if (graphqlDetails.statusCode !== undefined && graphqlDetails.statusCode !== 10) {
    if (manual) {
      return { ok: false, error: 'This submission is not Accepted.' };
    }
    return { ok: true, skipped: true, reason: 'Submission not accepted yet.' };
  }

  const titleSlug = graphqlDetails.titleSlug || hintSlug || getSlugFromPath();
  if (!titleSlug) {
    return { ok: false, error: 'Could not determine problem slug.' };
  }

  processedIds.add(submissionId);

  if (manual) {
    showToast({
      title: 'LeetCode Sync',
      subtitle: `Syncing submission #${submissionId}...`,
      variant: 'loading',
    });
  }

  try {
    const questionMeta = await fetchQuestionMetadata(titleSlug);
    const payload: LeetCodeSubmissionPayload = {
      submissionId,
      questionId: questionMeta.questionId,
      questionFrontendId: questionMeta.questionFrontendId,
      title: questionMeta.title,
      titleSlug: questionMeta.titleSlug,
      difficulty: questionMeta.difficulty,
      contentHtml: questionMeta.contentHtml,
      topicTags: questionMeta.topicTags,
      code: graphqlDetails.code,
      lang: graphqlDetails.lang || 'txt',
      langVerbose: graphqlDetails.langVerbose,
      runtimeDisplay: graphqlDetails.runtimeDisplay,
      runtimePercentile: graphqlDetails.runtimePercentile ?? null,
      memoryDisplay: graphqlDetails.memoryDisplay,
      memoryPercentile: graphqlDetails.memoryPercentile ?? null,
      timestamp: graphqlDetails.timestamp ?? Math.floor(Date.now() / 1000),
    };

    const response = await submitToBackground(payload);
    showSyncOutcomeToast(payload, response);
    return response;
  } catch (err) {
    processedIds.delete(submissionId);
    const errorMsg = err instanceof Error ? err.message : 'Unexpected sync error';
    showToast({
      title: 'LeetCode Sync Failed',
      subtitle: errorMsg,
      variant: 'error',
      durationMs: 7000,
    });
    return { ok: false, error: errorMsg };
  }
}

const CONTENT_GUARD = '__leetsyncContentInstalled';
const winAny = window as unknown as Record<string, unknown>;

if (!winAny[CONTENT_GUARD]) {
  winAny[CONTENT_GUARD] = true;

  window.addEventListener('message', (event: MessageEvent<MainWorldMessage>) => {
    if (event.source !== window) return;
    if (event.data?.source !== CHANNEL_SOURCE) return;
    if (event.data?.type === 'SUBMISSION_ACCEPTED' && event.data.payload) {
      void handleAcceptedSubmission(event.data.payload);
    }
  });

  chrome.runtime.onMessage.addListener(
    (message: ContentCommandMessage, _sender, sendResponse) => {
      if (message?.type === 'CHECK_SUBMISSION_ID' && message.submissionId) {
        handleCheckSubmissionById(
          message.submissionId,
          message.titleSlug,
          Boolean(message.manual),
        )
          .then((res) => sendResponse(res))
          .catch((err) => {
            sendResponse({
              ok: false,
              error: err instanceof Error ? err.message : 'Failed to sync submission.',
            });
          });
        return true;
      }
      return false;
    },
  );
}
