import { APICallError, RetryError, TypeValidationError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callWithFallback } from '@/lib/ai/provider-registry';

vi.unmock('ai');
vi.unmock('@/lib/ai/models');
vi.unmock('@/lib/ai/provider-registry');

const openai = 'openai:gpt-4o';
const anthropic = 'anthropic:claude-sonnet-4-6';
const google = 'google:gemini-2.0-flash';

function apiError(options: Pick<ConstructorParameters<typeof APICallError>[0], 'statusCode' | 'isRetryable'>) {
  return new APICallError({
    message: 'Provider request failed',
    url: 'https://example.test',
    requestBodyValues: {},
    ...options,
  });
}

describe('callWithFallback', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'test');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', undefined);
    vi.stubEnv('GROQ_API_KEY', undefined);
    vi.stubEnv('CEREBRAS_API_KEY', undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  describe.each([
    { name: 'bare', wrap: (error: APICallError) => error },
    {
      name: 'wrapped',
      wrap: (error: APICallError) => new RetryError({
        message: 'Failed after three attempts',
        reason: 'maxRetriesExceeded',
        errors: [error, error, error],
      }),
    },
  ])('$name APICallError', ({ wrap }) => {
    it.each([
      { name: 'rate limit', error: apiError({ statusCode: 429 }) },
      { name: 'server error', error: apiError({ statusCode: 503 }) },
      { name: 'network failure', error: apiError({ isRetryable: true }) },
    ])('falls back after a $name', async ({ error }) => {
      const call = vi.fn<(modelId: string) => Promise<string>>()
        .mockRejectedValueOnce(wrap(error))
        .mockResolvedValueOnce('answer');

      await expect(callWithFallback(openai, call)).resolves.toEqual({ result: 'answer', modelUsed: anthropic });
      expect(call.mock.calls).toEqual([[openai], [anthropic]]);
    });
  });

  it.each([
    { name: '400 bad request', error: apiError({ statusCode: 400 }) },
    { name: '401 unauthorized', error: apiError({ statusCode: 401 }) },
    {
      name: 'schema validation failure',
      error: new TypeValidationError({ value: {}, cause: new Error('Missing required field') }),
    },
    {
      name: 'RetryError ending in a non-retryable error',
      error: new RetryError({
        message: 'Retry failed with an unauthorized error',
        reason: 'errorNotRetryable',
        errors: [apiError({ statusCode: 429 }), apiError({ statusCode: 401 })],
      }),
    },
  ])('throws immediately after a $name', async ({ error }) => {
    const call = vi.fn<(modelId: string) => Promise<string>>().mockRejectedValue(error);

    await expect(callWithFallback(openai, call)).rejects.toBe(error);
    expect(call.mock.calls).toEqual([[openai]]);
  });

  it.each([{ status: 429 }, { status: 500 }, { code: 'ECONNREFUSED' }, { code: 'ETIMEDOUT' }])(
    'preserves fallback for legacy error %j',
    async (error) => {
      const call = vi.fn<(modelId: string) => Promise<string>>()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce('answer');

      await expect(callWithFallback(openai, call)).resolves.toEqual({ result: 'answer', modelUsed: anthropic });
      expect(call.mock.calls).toEqual([[openai], [anthropic]]);
    },
  );

  it('skips providers without keys and tries the preferred model only once', async () => {
    vi.stubEnv('OPENAI_API_KEY', undefined);
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test');
    const call = vi.fn<(modelId: string) => Promise<string>>()
      .mockRejectedValueOnce(apiError({ statusCode: 429 }))
      .mockResolvedValueOnce('answer');

    await expect(callWithFallback(anthropic, call)).resolves.toEqual({ result: 'answer', modelUsed: google });
    expect(call.mock.calls).toEqual([[anthropic], [google]]);
  });

  it('throws the last error when all configured providers fail', async () => {
    const lastError = apiError({ isRetryable: true });
    const call = vi.fn<(modelId: string) => Promise<string>>()
      .mockRejectedValueOnce(apiError({ statusCode: 429 }))
      .mockRejectedValueOnce(lastError);

    await expect(callWithFallback(openai, call)).rejects.toBe(lastError);
    expect(call.mock.calls).toEqual([[openai], [anthropic]]);
  });
});
