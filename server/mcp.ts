import express, { type Request, type Response, type Router } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  createPoll,
  generateEditToken,
  getPoll,
  hashEditToken,
  listRecentPolls,
  updatePoll,
  type PollRecord,
} from './db.ts';
import { validateCreatePollInput, validateUpdatePollInput } from './validation.ts';

const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const parsedCreateLimit = Number(process.env.MCP_CREATE_RATE_LIMIT);
const MAX_CREATES_PER_WINDOW =
  Number.isFinite(parsedCreateLimit) && parsedCreateLimit > 0 ? parsedCreateLimit : 20;
const parsedUpdateLimit = Number(process.env.MCP_UPDATE_RATE_LIMIT);
const MAX_UPDATES_PER_WINDOW =
  Number.isFinite(parsedUpdateLimit) && parsedUpdateLimit > 0 ? parsedUpdateLimit : 60;

const createTimestampsByIp = new Map<string, number[]>();
const updateTimestampsByIp = new Map<string, number[]>();

function checkRateLimit(
  store: Map<string, number[]>,
  ip: string,
  maxPerWindow: number
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (store.get(ip) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= maxPerWindow) {
    store.set(ip, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  store.set(ip, recent);

  // Periodic cleanup so the map never grows unbounded
  if (store.size > 1000) {
    for (const [key, list] of store) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        store.delete(key);
      } else {
        store.set(key, kept);
      }
    }
  }

  return { allowed: true };
}

function checkCreateRateLimit(ip: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return checkRateLimit(createTimestampsByIp, ip, MAX_CREATES_PER_WINDOW);
}

function checkUpdateRateLimit(ip: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return checkRateLimit(updateTimestampsByIp, ip, MAX_UPDATES_PER_WINDOW);
}

function resolveBaseUrl(req: Request): string {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const host = req.get('host');
  if (host) {
    return `${req.protocol}://${host}`;
  }
  const port = Number(process.env.PORT) || 3001;
  return `http://localhost:${port}`;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function extractPollId(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/poll\/([a-zA-Z0-9_-]+)/);
  if (match?.[1]) return match[1];
  return trimmed;
}

function formatPollSummary(
  poll: PollRecord,
  pollUrl: string,
  options: { verb?: 'created' | 'updated'; editToken?: string } = {}
): string {
  const verb = options.verb ?? 'created';
  const lines: string[] = [
    `Poll ${verb}: ${poll.question}`,
    `URL: ${pollUrl}`,
    `ID: ${poll.id}`,
  ];

  if (options.editToken) {
    lines.push(`Edit token: ${options.editToken} (save this to edit the poll later with update_poll)`);
  }

  if (poll.description) {
    lines.push(`Description: ${poll.description}`);
  }

  for (let i = 0; i < poll.questions.length; i += 1) {
    const q = poll.questions[i];
    if (poll.questions.length > 1) {
      const flags = [
        q.allowMultiple ? 'multiple choice' : 'single choice',
        q.required ? 'required' : 'optional',
      ].join(', ');
      lines.push(`\nQ${i + 1}. ${q.question} (${flags})`);
    } else {
      lines.push(`Mode: ${q.allowMultiple ? 'Multiple choice' : 'Single choice'}`);
    }

    for (const opt of q.options) {
      const extras: string[] = [];
      if (opt.url) extras.push(opt.url);
      if (opt.details) extras.push(opt.details);
      const suffix = extras.length > 0 ? ` — ${extras.join(' | ')}` : '';
      lines.push(`- ${opt.label}${suffix}`);
    }
  }

  return lines.join('\n');
}

const pollOptionSchema = z.union([
  z.string().min(1).max(160).describe('Option label text (1-160 characters).'),
  z.object({
    label: z.string().min(1).max(160).describe('Option label text (1-160 characters).'),
    url: z
      .string()
      .max(500)
      .optional()
      .describe('Optional http:// or https:// link attached to this option.'),
    details: z
      .string()
      .max(240)
      .optional()
      .describe('Optional short note or extra details for this option (max 240 characters).'),
  }),
]);

const pollQuestionSchema = z.object({
  question: z.string().min(1).max(280).describe('Question text (1-280 characters).'),
  options: z
    .array(pollOptionSchema)
    .min(2)
    .max(12)
    .describe('2 to 12 answer options. Each option can be a string or an object with label, optional url, and optional details.'),
  allowMultiple: z
    .boolean()
    .optional()
    .describe('Allow voters to select multiple options for this question (default: false).'),
  required: z
    .boolean()
    .optional()
    .describe('Whether voters must answer this question (first question is always required; follow-ups default to false).'),
});

const updatePollOptionSchema = z.union([
  z.string().min(1).max(160).describe('New option label text (1-160 characters).'),
  z.object({
    id: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Existing option ID (from create_poll or get_poll) to update in place and preserve its votes. Omit to add a new option.'),
    label: z.string().min(1).max(160).describe('Option label text (1-160 characters).'),
    url: z
      .string()
      .max(500)
      .optional()
      .describe('Optional http:// or https:// link attached to this option.'),
    details: z
      .string()
      .max(240)
      .optional()
      .describe('Optional short note or extra details for this option (max 240 characters).'),
  }),
]);

const updatePollQuestionSchema = z.object({
  id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Existing question ID (from create_poll or get_poll) to update in place and preserve votes. Omit to add a new question.'),
  question: z.string().min(1).max(280).describe('Question text (1-280 characters).'),
  options: z
    .array(updatePollOptionSchema)
    .min(2)
    .max(12)
    .describe('2 to 12 answer options. Include existing option `id` values to preserve their votes; omit `id` for new options.'),
  allowMultiple: z
    .boolean()
    .optional()
    .describe('Allow voters to select multiple options for this question (default: false).'),
  required: z
    .boolean()
    .optional()
    .describe('Whether voters must answer this question (first question is always required; follow-ups default to false).'),
});

export interface CreateMcpRouterOptions {
  onPollUpdated?: (pollId: string) => void;
}

function createMcpServer(
  baseUrl: string,
  clientIp: string,
  routerOptions: CreateMcpRouterOptions = {}
): McpServer {
  const server = new McpServer(
    {
      name: 'poll-walker',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.registerTool(
    'create_poll',
    {
      title: 'Create Poll',
      description:
        'Create a new public live poll on Poll Walker. Supports single-question polls (pass `question` and `options`) or multi-question polls (pass `questions`, up to 10). Each question has 2-12 options, and every option can include a link (`url`) and extra notes (`details`). Returns the shareable public poll URL and an `editToken` needed to edit the poll later with `update_poll`.',
      inputSchema: {
        question: z
          .string()
          .max(280)
          .optional()
          .describe(
            'Poll question (for a single-question poll) or overall poll title (optional when `questions` is provided).'
          ),
        description: z
          .string()
          .max(500)
          .optional()
          .describe('Optional description or context shown below the poll title (max 500 characters).'),
        options: z
          .array(pollOptionSchema)
          .min(2)
          .max(12)
          .optional()
          .describe(
            '2 to 12 answer options for a single-question poll. Each item can be a string or `{ label, url?, details? }`.'
          ),
        allowMultiple: z
          .boolean()
          .optional()
          .describe('Allow voters to pick multiple options in a single-question poll (default: false).'),
        questions: z
          .array(pollQuestionSchema)
          .min(1)
          .max(10)
          .optional()
          .describe('Use this instead of `options` to create a multi-question poll with 1 to 10 questions.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      const rateLimit = checkCreateRateLimit(clientIp);
      if (!rateLimit.allowed) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Rate limit exceeded. Please try again in ${rateLimit.retryAfterSec} seconds.`,
            },
          ],
        };
      }

      const validated = validateCreatePollInput(args as Record<string, unknown>);
      if (validated.error !== undefined) {
        return {
          isError: true,
          content: [{ type: 'text', text: validated.error }],
        };
      }

      const editToken = generateEditToken();
      const poll = await createPoll({
        ...validated.data,
        editTokenHash: hashEditToken(editToken),
      });
      if (!poll) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'Failed to create poll.' }],
        };
      }

      const pollUrl = `${baseUrl}/poll/${poll.id}`;
      return {
        content: [
          {
            type: 'text',
            text: formatPollSummary(poll, pollUrl, { verb: 'created', editToken }),
          },
        ],
        structuredContent: {
          url: pollUrl,
          editToken,
          poll,
        },
      };
    }
  );

  server.registerTool(
    'update_poll',
    {
      title: 'Update Poll',
      description:
        'Edit an existing Poll Walker poll using the `editToken` returned by `create_poll`. Supports updating the title (`question`), `description`, single-question `options`/`allowMultiple`, or the full `questions` list (1-10 questions, 2-12 options each). To preserve existing votes on kept questions and options, pass their existing `id` values (from `create_poll` or `get_poll`). Omit `id` for newly added questions or options; any existing question or option omitted from the list will be removed along with its votes.',
      inputSchema: {
        pollId: z
          .string()
          .min(1)
          .max(200)
          .describe('The poll ID (e.g. "aB3dE5fG") or full Poll Walker poll URL.'),
        editToken: z
          .string()
          .min(1)
          .max(200)
          .describe('The edit token returned by `create_poll` when this poll was created.'),
        question: z
          .string()
          .max(280)
          .optional()
          .describe('Updated poll question (for single-question polls) or overall poll title.'),
        description: z
          .string()
          .max(500)
          .optional()
          .describe('Updated description shown below the poll title (pass empty string to clear).'),
        options: z
          .array(updatePollOptionSchema)
          .min(2)
          .max(12)
          .optional()
          .describe(
            'Updated options for a single-question poll (2-12 items). Include each kept option\'s `id` to preserve its votes; omit `id` for new options.'
          ),
        allowMultiple: z
          .boolean()
          .optional()
          .describe('Updated multiple-choice setting for a single-question poll.'),
        questions: z
          .array(updatePollQuestionSchema)
          .min(1)
          .max(10)
          .optional()
          .describe(
            'Updated list of questions (1-10). Include existing question and option `id` values to update them in place and preserve votes; omit `id` for new questions or options.'
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const rateLimit = checkUpdateRateLimit(clientIp);
      if (!rateLimit.allowed) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Rate limit exceeded. Please try again in ${rateLimit.retryAfterSec} seconds.`,
            },
          ],
        };
      }

      const id = extractPollId(args.pollId);
      const validated = validateUpdatePollInput(args as Record<string, unknown>);
      if (validated.error !== undefined) {
        return {
          isError: true,
          content: [{ type: 'text', text: validated.error }],
        };
      }

      const result = await updatePoll({
        pollId: id,
        editToken: args.editToken,
        ...validated.data,
      });

      if (result.status === 'not_found') {
        return {
          isError: true,
          content: [{ type: 'text', text: `Poll "${id}" not found.` }],
        };
      }
      if (result.status === 'unauthorized' || result.status === 'invalid') {
        return {
          isError: true,
          content: [{ type: 'text', text: result.message }],
        };
      }

      routerOptions.onPollUpdated?.(result.poll.id);

      const pollUrl = `${baseUrl}/poll/${result.poll.id}`;
      return {
        content: [
          {
            type: 'text',
            text: formatPollSummary(result.poll, pollUrl, { verb: 'updated' }),
          },
        ],
        structuredContent: {
          url: pollUrl,
          poll: result.poll,
        },
      };
    }
  );

  server.registerTool(
    'get_poll',
    {
      title: 'Get Poll',
      description:
        'Retrieve a Poll Walker poll by ID or URL, including its questions, options (with links and details), live vote counts, percentages, and public voter list.',
      inputSchema: {
        pollId: z
          .string()
          .min(1)
          .max(200)
          .describe('The poll ID (e.g. "aB3dE5fG") or full Poll Walker poll URL.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ pollId }) => {
      const id = extractPollId(pollId);
      const poll = await getPoll(id);
      if (!poll) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Poll "${id}" not found.` }],
        };
      }

      const pollUrl = `${baseUrl}/poll/${poll.id}`;
      const payload = { url: pollUrl, poll };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
        structuredContent: payload,
      };
    }
  );

  server.registerTool(
    'list_recent_polls',
    {
      title: 'List Recent Polls',
      description:
        'List the most recently created public polls on Poll Walker with their shareable URLs, question counts, option counts, and total voters.',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(25)
          .optional()
          .describe('Maximum number of recent polls to return (1-25, default: 12).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit }) => {
      const polls = await listRecentPolls(limit ?? 12);
      const items = polls.map((p) => ({
        ...p,
        url: `${baseUrl}/poll/${p.id}`,
      }));

      const payload = { polls: items };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
        structuredContent: payload,
      };
    }
  );

  return server;
}

export function createMcpRouter(options: CreateMcpRouterOptions = {}): Router {
  const router = express.Router();

  // Public CORS headers so remote MCP clients and web inspectors can connect directly.
  router.use((req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID'
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, Mcp-Protocol-Version');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.post('/', async (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req);
    const clientIp = getClientIp(req);
    const server = createMcpServer(baseUrl, clientIp, options);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('MCP request failed:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal server error',
          },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).setHeader('Allow', 'POST, OPTIONS').json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Use POST for stateless Streamable HTTP MCP requests.',
      },
      id: null,
    });
  };

  router.get('/', methodNotAllowed);
  router.delete('/', methodNotAllowed);

  return router;
}
