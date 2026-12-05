export interface CapturedSubmitPayload {
  slug: string;
  lang?: string;
  questionId?: string;
  typedCode?: string;
}

export interface SubmissionCheckPayload {
  state?: string;
  status_code?: number;
  status_msg?: string;
  lang?: string;
  typed_code?: string;
  question_id?: string | number;
  submission_id?: string | number;
  status_runtime?: string;
  status_memory?: string;
  runtime_percentile?: number;
  memory_percentile?: number;
}

const CHANNEL_SOURCE = 'LEETSYNC_MAIN_WORLD';

(() => {
  const globalFlag = '__leetsyncInterceptorInstalled';
  const win = window as unknown as Record<string, unknown>;
  if (win[globalFlag]) {
    return;
  }
  win[globalFlag] = true;

  const submitById = new Map<string, CapturedSubmitPayload>();
  let latestSubmit: CapturedSubmitPayload | null = null;
  const emittedSubmissionIds = new Set<string>();

  function extractUrl(input: RequestInfo | URL): string {
    if (typeof input === 'string') return input;
    if (input instanceof URL) return input.href;
    return input.url;
  }

  function extractSlugFromSubmitUrl(url: string): string | null {
    const match = url.match(/\/problems\/([^/?#]+)\/submit\/?/);
    return match ? match[1] : null;
  }

  function extractSubmissionIdFromCheckUrl(url: string): string | null {
    const match = url.match(/\/submissions\/detail\/(\d+)\/check\/?/);
    return match ? match[1] : null;
  }

  function extractSlugFromLocation(): string | null {
    const match = window.location.pathname.match(/^\/problems\/([^/]+)/);
    return match ? match[1] : null;
  }

  function tryParseSubmitBody(
    slug: string,
    bodyText: string | null | undefined,
  ): CapturedSubmitPayload | null {
    if (!bodyText) return null;
    try {
      const parsed = JSON.parse(bodyText) as {
        lang?: string;
        question_id?: string | number;
        typed_code?: string;
      };
      const payload: CapturedSubmitPayload = {
        slug,
        lang: parsed.lang,
        questionId: parsed.question_id ? String(parsed.question_id) : undefined,
        typedCode: parsed.typed_code,
      };
      latestSubmit = payload;
      return payload;
    } catch {
      return null;
    }
  }

  function tryEmitAccepted(submissionId: string, checkData: SubmissionCheckPayload): void {
    const isSuccess = checkData.state === 'SUCCESS';
    const isAccepted =
      checkData.status_code === 10 || checkData.status_msg === 'Accepted';

    if (!isSuccess || !isAccepted) {
      return;
    }

    if (emittedSubmissionIds.has(submissionId)) {
      return;
    }
    emittedSubmissionIds.add(submissionId);

    const submitInfo = submitById.get(submissionId) ?? latestSubmit ?? undefined;
    const slug = submitInfo?.slug || extractSlugFromLocation() || '';

    window.postMessage(
      {
        source: CHANNEL_SOURCE,
        type: 'SUBMISSION_ACCEPTED',
        payload: {
          submissionId,
          slug,
          checkData,
          submitData: submitInfo,
        },
      },
      window.location.origin,
    );
  }

  // 1. Intercept window.fetch (supports both string/URL and Request inputs)
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
    const [input, init] = args;
    const url = extractUrl(input);

    const submitSlug = extractSlugFromSubmitUrl(url);
    let pendingSubmit: CapturedSubmitPayload | null = null;
    if (submitSlug) {
      if (typeof init?.body === 'string') {
        pendingSubmit = tryParseSubmitBody(submitSlug, init.body);
      } else if (input instanceof Request) {
        try {
          const text = await input.clone().text();
          pendingSubmit = tryParseSubmitBody(submitSlug, text);
        } catch {
          // ignore
        }
      }
    }

    const response = await originalFetch(...args);

    if (submitSlug) {
      response
        .clone()
        .json()
        .then((resData: { submission_id?: string | number }) => {
          if (resData?.submission_id && pendingSubmit) {
            submitById.set(String(resData.submission_id), pendingSubmit);
          }
        })
        .catch(() => {});
    }

    const checkId = extractSubmissionIdFromCheckUrl(url);
    if (checkId) {
      response
        .clone()
        .json()
        .then((checkData: SubmissionCheckPayload) => {
          tryEmitAccepted(checkId, checkData);
        })
        .catch(() => {});
    }

    return response;
  };

  // 2. Intercept XMLHttpRequest as fallback in case axios/XHR is used
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const xhrMeta = new WeakMap<XMLHttpRequest, { url: string; method: string }>();

  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) {
    xhrMeta.set(this, {
      method: method.toUpperCase(),
      url: typeof url === 'string' ? url : url.href,
    });
    return origOpen.call(
      this,
      method,
      url,
      async ?? true,
      username ?? null,
      password ?? null,
    );
  };

  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    const meta = xhrMeta.get(this);
    if (meta) {
      const submitSlug = extractSlugFromSubmitUrl(meta.url);
      let pendingSubmit: CapturedSubmitPayload | null = null;
      if (submitSlug && typeof body === 'string') {
        pendingSubmit = tryParseSubmitBody(submitSlug, body);
      }

      const checkId = extractSubmissionIdFromCheckUrl(meta.url);
      if (submitSlug || checkId) {
        this.addEventListener('load', () => {
          try {
            const data = JSON.parse(this.responseText) as SubmissionCheckPayload & {
              submission_id?: string | number;
            };
            if (submitSlug && data?.submission_id && pendingSubmit) {
              submitById.set(String(data.submission_id), pendingSubmit);
            }
            if (checkId) {
              tryEmitAccepted(checkId, data);
            }
          } catch {
            // ignore non-JSON XHR
          }
        });
      }
    }
    return origSend.call(this, body);
  };
})();
