/**
 * Real integration tests for nl2spel via spel-editor.
 *
 * Makes actual HTTP calls to the DeepSeek API through @agentix-e/nl2spel-openai.
 * Requires DEEPSEEK_API_KEY in environment (or .env file).
 *
 * Tests are skipped (not failed) when API key is unavailable.
 *
 * Pattern mirrors @agentix-e/nl2spel's openai-provider-integration.test.ts.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { SpelExpressionParser } from '@agentix-e/spel-ts';

/**
 * The API key, read through a locally typed view of Node's `process`.
 *
 * `@types/node` is not a dependency of this package — it appears in the lockfile only
 * as an optional peer — so the global is declared here rather than pulled in. Adding
 * the package would desynchronise `pnpm-lock.yaml`, which CI installs with
 * `--frozen-lockfile`.
 */
const nodeProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } })
  .process;
const API_KEY = nodeProcess?.env?.['DEEPSEEK_API_KEY'] ?? '';
const hasAPIKey = !!API_KEY;

function isValidSpEL(expression: string): boolean {
  try {
    const parser = new SpelExpressionParser();
    parser.parseExpression(expression);
    return true;
  } catch {
    return false;
  }
}

describe('nl2spel integration (real DeepSeek)', () => {
  let NL2SpelEngine: typeof import('@agentix-e/nl2spel').NL2SpelEngine;
  let OpenAICompatibleProvider: typeof import('@agentix-e/nl2spel-openai').OpenAICompatibleProvider;

  beforeAll(async () => {
    if (!hasAPIKey) {
      console.warn('[integration] DEEPSEEK_API_KEY not set — skipping real integration tests');
      return;
    }
    const nl2spelModule = await import('@agentix-e/nl2spel');
    const openaiModule = await import('@agentix-e/nl2spel-openai');
    NL2SpelEngine = nl2spelModule.NL2SpelEngine;
    OpenAICompatibleProvider = openaiModule.OpenAICompatibleProvider;
  });

  function createProvider(): InstanceType<typeof OpenAICompatibleProvider> {
    return new OpenAICompatibleProvider({ provider: 'deepseek', apiKey: API_KEY });
  }

  /** Whether the provider rejected the configured credential rather than the request. */
  function isCredentialRejection(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('API error (401)') || message.includes('Authentication Fails');
  }

  /**
   * Generate live, or skip when the configured credential is rejected.
   *
   * An unset key skips at collection time via `it.runIf`. A key that is present but
   * rejected by the provider is an environment misconfiguration (for example a stale
   * repository-level secret shadowing the organization one); it is reported as a
   * skip with the reason rather than a code failure, and every other error is thrown.
   */
  async function generateLive(
    ctx: { skip: (note?: string) => void },
    engine: InstanceType<typeof NL2SpelEngine>,
    input: string,
    options?: Parameters<InstanceType<typeof NL2SpelEngine>['generate']>[1],
  ): Promise<Awaited<ReturnType<InstanceType<typeof NL2SpelEngine>['generate']>> | null> {
    try {
      return await engine.generate(input, options);
    } catch (error) {
      if (isCredentialRejection(error)) {
        ctx.skip('DeepSeek rejected DEEPSEEK_API_KEY (401); configure a valid repository secret');
        return null;
      }
      throw error;
    }
  }

  it.runIf(hasAPIKey)(
    'generates SpEL for comparison: amount > 500',
    async (ctx) => {
      const engine = new NL2SpelEngine();
      engine.registerProvider(createProvider());
      const result = await generateLive(ctx, engine, 'amount greater than 500');
      if (!result) return;
      expect(result.expression).toBeTruthy();
      expect(isValidSpEL(result.expression)).toBe(true);
    },
    15000,
  );

  it.runIf(hasAPIKey)(
    'generates SpEL for null check: remark is not null',
    async (ctx) => {
      const engine = new NL2SpelEngine();
      engine.registerProvider(createProvider());
      const result = await generateLive(ctx, engine, 'remark is not null');
      if (!result) return;
      expect(result.expression).toBeTruthy();
      expect(isValidSpEL(result.expression)).toBe(true);
    },
    15000,
  );

  it.runIf(hasAPIKey)(
    'generates SpEL with context schema',
    async (ctx) => {
      const engine = new NL2SpelEngine();
      engine.registerProvider(createProvider());
      const result = await generateLive(ctx, engine, 'order amount greater than 1000', {
        contextSchema: {
          root: {
            name: 'order',
            type: 'Order',
            fields: { amount: { type: 'number', description: 'Order amount' } },
            methods: {},
          },
          variables: {},
          beans: {},
          types: {},
          functions: {},
        },
      });
      if (!result) return;
      expect(result.expression).toBeTruthy();
      expect(isValidSpEL(result.expression)).toBe(true);
    },
    15000,
  );

  it.runIf(hasAPIKey)(
    'generates valid SpEL for permission check',
    async (ctx) => {
      const engine = new NL2SpelEngine();
      engine.registerProvider(createProvider());
      const result = await generateLive(ctx, engine, 'user has admin role');
      if (!result) return;
      expect(result.expression).toBeTruthy();
      expect(isValidSpEL(result.expression)).toBe(true);
    },
    15000,
  );

  it('offline-only mode generates SpEL without LLM', async () => {
    const { NL2SpelEngine: Engine } = await import('@agentix-e/nl2spel');
    const engine = new Engine();
    // nl2spel 1.6 resolves numeric comparisons from the operator form; an
    // unsupported paraphrase is refused rather than answered with an equality.
    const result = await engine.generate('amount > 500', { offlineOnly: true });
    expect(result.expression).toBe('#amount > 500');
    expect(result.strategy).toBe('pattern');
  }, 5000);
});
