import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { betaRefusalFallbackMiddleware } from '@anthropic-ai/sdk/lib/middleware';
import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { httpError } from '../async-handler.js';
import { ASK_OUTPUT_SCHEMA, ASK_SYSTEM_PROMPT } from './prompt.js';

const FORMAT = jsonSchemaOutputFormat(ASK_OUTPUT_SCHEMA);

/**
 * Ask Claude through Google Vertex AI, so the request stays inside the Google
 * Cloud project (and its BAA). Auth is the Cloud Run service account via
 * Application Default Credentials; there is no Anthropic API key.
 *
 * Returns { answer, citations: string[] } or throws an HTTP error. Never logs
 * the question, the records or the answer.
 *
 * @param {{ projectId: string, region: string, model: string, fallbackModel?: string, client?: object }} opts
 */
export function createVertexAsker({ projectId, region, model, fallbackModel, client }) {
  const vertex =
    client ??
    new AnthropicVertex({
      projectId,
      region,
      // A refused request is retried once on the fallback model (Vertex has
      // no server-side `fallbacks`, so this runs in the SDK).
      middleware: fallbackModel
        ? [betaRefusalFallbackMiddleware([{ model: fallbackModel }])]
        : [],
      // Silence the SDK's own logger: its messages can include request bodies.
      logLevel: 'off',
    });

  async function once(question, contextText) {
    return vertex.messages.parse({
      model,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: FORMAT },
      system: ASK_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `${contextText}\n\n<question>\n${question}\n</question>`,
        },
      ],
    });
  }

  return {
    kind: 'vertex',
    async ask({ question, contextText }) {
      let response;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await once(question, contextText);
        } catch (err) {
          if (err instanceof Anthropic.RateLimitError) {
            throw httpError(
              429,
              'ask_busy',
              'Ask is busy right now. Try again in a minute.',
            );
          }
          if (err instanceof Anthropic.APIError) {
            throw httpError(502, 'ask_failed', 'Ask could not reach the AI service.');
          }
          if (err instanceof SyntaxError) continue; // cut-off JSON: retry once
          throw httpError(502, 'ask_failed', 'Ask could not reach the AI service.');
        }
        // A schema miss can succeed on resend; anything else is final.
        if (response.stop_reason !== 'schema_enforcement_failed') break;
      }

      if (response?.stop_reason === 'refusal') {
        return {
          answer:
            "I can't help with that question. Try asking about what your lab results or medications show.",
          citations: [],
        };
      }
      if (response?.stop_reason !== 'end_turn' || !response.parsed_output) {
        throw httpError(
          502,
          'ask_failed',
          'Ask did not get a complete answer. Try again.',
        );
      }
      const { answer, citations } = response.parsed_output;
      return {
        answer: String(answer || '').trim(),
        citations: Array.isArray(citations) ? citations : [],
      };
    },
  };
}
