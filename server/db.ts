import crypto from 'node:crypto';
import { SQL } from 'bun';

export interface PollOptionInput {
  label: string;
  details?: string;
  url?: string;
}

export interface PollOptionRecord {
  id: number;
  questionId: number;
  label: string;
  details: string;
  url: string;
  votes: number;
  percentage: number;
}

export interface PollQuestionInput {
  question: string;
  allowMultiple?: boolean;
  required?: boolean;
  options: Array<string | PollOptionInput>;
}

export interface PollQuestionRecord {
  id: number;
  question: string;
  allowMultiple: boolean;
  required: boolean;
  totalVotes: number;
  unansweredVotes: number;
  unansweredPercentage: number;
  options: PollOptionRecord[];
}

export interface PollVoterRecord {
  name: string;
  optionIds: number[];
  isYou: boolean;
}

export interface PollRecord {
  id: string;
  question: string;
  description: string;
  allowMultiple: boolean;
  createdAt: string;
  totalVoters: number;
  totalVotes: number;
  hasVoted: boolean;
  votedOptionIds: number[];
  voters: PollVoterRecord[];
  options: PollOptionRecord[];
  questions: PollQuestionRecord[];
}

export interface RecentPollRecord {
  id: string;
  question: string;
  allowMultiple: boolean;
  createdAt: string;
  questionCount: number;
  optionCount: number;
  totalVoters: number;
  optionVotes: number[];
}

export interface VoterContext {
  voterToken: string | null;
  ipHash: string;
  enforceIp?: boolean;
}

export interface CreatePollParams {
  question: string;
  description?: string;
  options?: Array<string | PollOptionInput>;
  allowMultiple?: boolean;
  questions?: PollQuestionInput[];
  editTokenHash?: string;
}

export interface UpdatePollOptionInput {
  id?: number;
  label: string;
  details?: string;
  url?: string;
}

export interface UpdatePollQuestionInput {
  id?: number;
  question: string;
  allowMultiple?: boolean;
  required?: boolean;
  options: Array<string | UpdatePollOptionInput>;
}

export interface UpdatePollParams {
  pollId: string;
  editToken: string;
  question?: string;
  description?: string;
  allowMultiple?: boolean;
  options?: Array<string | UpdatePollOptionInput>;
  questions?: UpdatePollQuestionInput[];
}

export type UpdatePollResult =
  | { status: 'not_found' }
  | { status: 'unauthorized'; message: string }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; poll: PollRecord };

export interface VoteParams {
  pollId: string;
  optionIds: unknown[];
  voterToken: string | null;
  ipHash: string;
  enforceIp?: boolean;
}

export interface RecordVoteParams extends VoteParams {
  voterToken: string;
  voterName: unknown;
}

export type RecordVoteResult =
  | { status: 'not_found' }
  | { status: 'invalid'; message: string }
  | { status: 'duplicate'; poll: PollRecord | null }
  | { status: 'name_taken'; message: string }
  | { status: 'ok'; poll: PollRecord | null; actorName: string };

export type UpdateVoteResult =
  | { status: 'not_found' }
  | { status: 'invalid'; message: string }
  | { status: 'not_voted'; message: string }
  | { status: 'ok'; poll: PollRecord | null; actorName: string };

interface PollRow {
  id: string;
  question: string;
  description: string;
  allow_multiple: boolean;
  created_at: string;
}

interface PollAllowMultipleRow {
  id: string;
  allow_multiple: boolean;
}

interface QuestionRow {
  id: number;
  poll_id: string;
  question: string;
  allow_multiple: boolean;
  required: boolean;
  position: number;
}

interface OptionWithVotesRow {
  id: number;
  question_id: number;
  label: string;
  details: string;
  url: string;
  position: number;
  votes: number | string;
}

interface OptionQuestionRow {
  id: number;
  question_id: number;
}

interface CountRow {
  count: number | string;
}

interface VoterTokenRow {
  voter_token: string;
}

interface OptionIdRow {
  option_id: number;
}

interface VoterRecordRow {
  voter_token: string;
  voter_name: string;
}

interface VoterVoteRow {
  voter_token: string;
  option_id: number;
}

interface RecentPollRow {
  id: string;
  question: string;
  allow_multiple: boolean;
  created_at: string;
  question_count: number | string;
  option_count: number | string;
  total_voters: number | string;
}

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const sql = databaseUrl ? new SQL(databaseUrl) : new SQL();

let ipHashSecret = '';

export async function initDb(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TEXT NOT NULL,
      edit_token_hash TEXT NOT NULL DEFAULT ''
    )
  `;

  await sql`
    ALTER TABLE polls
    ADD COLUMN IF NOT EXISTS edit_token_hash TEXT NOT NULL DEFAULT ''
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS questions (
      id SERIAL PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
      required BOOLEAN NOT NULL DEFAULT TRUE,
      position INTEGER NOT NULL
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_questions_poll
      ON questions (poll_id, position)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS options (
      id SERIAL PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_options_poll
      ON options (poll_id, position)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS voter_records (
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      voter_token TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      voter_name TEXT NOT NULL DEFAULT '',
      voter_name_key TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (poll_id, voter_token)
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_voter_records_poll_ip
      ON voter_records (poll_id, ip_hash)
  `;

  // Case-insensitive unique names per poll; legacy (nameless) rows have an empty key and are exempt.
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_voter_records_poll_name
      ON voter_records (poll_id, voter_name_key) WHERE voter_name_key <> ''
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS votes (
      id SERIAL PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      option_id INTEGER NOT NULL REFERENCES options(id) ON DELETE CASCADE,
      voter_token TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_votes_poll_option
      ON votes (poll_id, option_id)
  `;

  ipHashSecret = await loadIpHashSecret();
}

export async function checkDbHealth(): Promise<void> {
  await sql`SELECT 1`;
}

export async function closeDb(): Promise<void> {
  await sql.close();
}

const MAX_VOTER_NAME_LENGTH = 40;
export const NAME_TAKEN_MESSAGE = 'That name has already voted on this poll.';

export type NormalizeVoterNameResult =
  | { valid: true; name: string; key: string }
  | { valid: false; message: string };

// Trims, NFKC-normalises and collapses whitespace. Names containing invisible/format
// characters are rejected (they would let two identical-looking names coexist). The key used
// for uniqueness is the lowercased form with two extra folds: ß -> ss and final sigma ς -> σ.
// Accents are deliberately kept (José and Jose are different people).
export function normalizeVoterName(raw: unknown): NormalizeVoterNameResult {
  const missing = { valid: false, message: 'Please enter your name.' } as const;
  if (typeof raw !== 'string') return missing;

  const trimmed = raw.normalize('NFKC').trim();
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u2800\u3164\u115F\u1160]/u.test(trimmed)) return missing;

  const name = trimmed.replace(/\s+/gu, ' ');
  if (!/[\p{L}\p{N}]/u.test(name)) return missing;
  if (Array.from(name).length > MAX_VOTER_NAME_LENGTH) {
    return { valid: false, message: 'Name must be 40 characters or fewer.' };
  }

  const key = name.toLocaleLowerCase('en').replace(/ß/g, 'ss').replace(/ς/g, 'σ');
  return { valid: true, name, key };
}

function generatePollId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.randomBytes(8);
  let id = '';
  for (let i = 0; i < bytes.length; i += 1) {
    id += alphabet[bytes[i] % alphabet.length];
  }
  return id;
}

export function generateEditToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashEditToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyEditToken(provided: string, storedHash: string): boolean {
  const trimmed = provided.trim();
  if (!trimmed || !storedHash) return false;
  const computed = Buffer.from(hashEditToken(trimmed), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

// Secret key for IP hashing: env IP_HASH_SECRET if set, otherwise a random secret
// generated once and persisted in PostgreSQL's app_settings table.
async function loadIpHashSecret(): Promise<string> {
  const fromEnv = process.env.IP_HASH_SECRET;
  if (fromEnv) return fromEnv;

  const generated = crypto.randomBytes(32).toString('hex');
  await sql`
    INSERT INTO app_settings (key, value)
    VALUES ('ip_hash_secret', ${generated})
    ON CONFLICT (key) DO NOTHING
  `;

  const rows = (await sql`
    SELECT value FROM app_settings WHERE key = 'ip_hash_secret'
  `) as Array<{ value: string }>;

  const secret = rows[0]?.value?.trim();
  if (!secret) {
    throw new Error('Failed to load or initialize ip_hash_secret');
  }
  return secret;
}

export function hashIp(ip: string, pollId: string): string {
  if (!ipHashSecret) throw new Error('IP hash secret is empty (initDb not called)');
  return crypto
    .createHmac('sha256', ipHashSecret)
    .update(`${pollId}:${ip || 'unknown'}`)
    .digest('hex');
}

// Deletes polls whose last activity (creation or latest vote) is older than the
// retention window. Options, votes and voter records go with them via ON DELETE CASCADE.
export async function deleteExpiredPolls(retentionDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const deleted = (await sql`
    DELETE FROM polls
    WHERE GREATEST(
      created_at,
      COALESCE((SELECT MAX(created_at) FROM votes WHERE votes.poll_id = polls.id), ''),
      COALESCE((SELECT MAX(created_at) FROM voter_records WHERE voter_records.poll_id = polls.id), '')
    ) < ${cutoff}
    RETURNING id
  `) as Array<{ id: string }>;
  return deleted.length;
}

export async function createPoll({
  question,
  description = '',
  options = [],
  allowMultiple = false,
  questions,
  editTokenHash = '',
}: CreatePollParams): Promise<PollRecord | null> {
  const now = new Date().toISOString();
  let id = generatePollId();

  while (true) {
    const existing = (await sql`SELECT 1 FROM polls WHERE id = ${id}`) as unknown[];
    if (existing.length === 0) break;
    id = generatePollId();
  }

  const questionList: PollQuestionInput[] =
    questions && questions.length > 0
      ? questions
      : [{ question, allowMultiple, options }];

  const pollTitle = question.trim() || questionList[0].question.trim();
  const pollAllowMultiple = Boolean(questionList[0]?.allowMultiple);

  await sql.begin(async (tx) => {
    await tx`
      INSERT INTO polls (id, question, description, allow_multiple, created_at, edit_token_hash)
      VALUES (${id}, ${pollTitle}, ${description}, ${pollAllowMultiple}, ${now}, ${editTokenHash})
    `;

    for (let qIndex = 0; qIndex < questionList.length; qIndex += 1) {
      const q = questionList[qIndex];
      const isRequired = qIndex === 0 ? true : q.required !== false;
      const qRows = (await tx`
        INSERT INTO questions (poll_id, question, allow_multiple, required, position)
        VALUES (${id}, ${q.question}, ${Boolean(q.allowMultiple)}, ${isRequired}, ${qIndex})
        RETURNING id
      `) as Array<{ id: number }>;
      const questionId = Number(qRows[0].id);

      for (let index = 0; index < q.options.length; index += 1) {
        const option = q.options[index];
        const label = typeof option === 'string' ? option : option.label;
        const details = typeof option === 'string' ? '' : option.details || '';
        const url = typeof option === 'string' ? '' : option.url || '';
        await tx`
          INSERT INTO options (poll_id, question_id, label, details, url, position)
          VALUES (${id}, ${questionId}, ${label}, ${details}, ${url}, ${index})
        `;
      }
    }
  });

  return getPoll(id);
}

interface PollForUpdateRow {
  id: string;
  question: string;
  description: string;
  allow_multiple: boolean;
  edit_token_hash: string;
}

export async function updatePoll({
  pollId,
  editToken,
  question,
  description,
  allowMultiple,
  options,
  questions,
}: UpdatePollParams): Promise<UpdatePollResult> {
  const outcome = await sql.begin(
    async (
      tx
    ): Promise<
      | { status: 'not_found' }
      | { status: 'unauthorized'; message: string }
      | { status: 'invalid'; message: string }
      | { status: 'ok' }
    > => {
      const pollRows = (await tx`
        SELECT id, question, description, allow_multiple, edit_token_hash
        FROM polls
        WHERE id = ${pollId}
        FOR UPDATE
      `) as PollForUpdateRow[];
      const poll = pollRows[0];
      if (!poll) {
        return { status: 'not_found' };
      }

      if (!poll.edit_token_hash) {
        return {
          status: 'unauthorized',
          message: 'This poll cannot be edited because no edit token was issued when it was created.',
        };
      }
      if (!verifyEditToken(editToken, poll.edit_token_hash)) {
        return { status: 'unauthorized', message: 'Invalid edit token.' };
      }

      const existingQuestionRows = (await tx`
        SELECT id, poll_id, question, allow_multiple, required, position
        FROM questions
        WHERE poll_id = ${pollId}
        ORDER BY position ASC, id ASC
      `) as QuestionRow[];

      const existingOptionRows = (await tx`
        SELECT id, question_id
        FROM options
        WHERE poll_id = ${pollId}
      `) as OptionQuestionRow[];

      // Resolve single-question shorthand (`options`) into `questions`
      let resolvedQuestions: UpdatePollQuestionInput[] | undefined = questions;
      if (!resolvedQuestions && options !== undefined) {
        if (existingQuestionRows.length > 1) {
          return {
            status: 'invalid',
            message: 'This is a multi-question poll; pass `questions` instead of `options`.',
          };
        }
        const onlyQuestion = existingQuestionRows[0];
        resolvedQuestions = [
          {
            id: onlyQuestion ? Number(onlyQuestion.id) : undefined,
            question:
              question !== undefined && question.trim()
                ? question.trim()
                : onlyQuestion?.question ?? poll.question,
            allowMultiple:
              allowMultiple !== undefined
                ? allowMultiple
                : Boolean(onlyQuestion?.allow_multiple ?? poll.allow_multiple),
            required: true,
            options,
          },
        ];
      }

      if (resolvedQuestions) {
        const existingQuestionIds = new Set(existingQuestionRows.map((r) => Number(r.id)));
        const existingOptionToQuestion = new Map<number, number>();
        const existingOptionsByQuestion = new Map<number, number[]>();
        for (const row of existingOptionRows) {
          const optId = Number(row.id);
          const qId = Number(row.question_id);
          existingOptionToQuestion.set(optId, qId);
          const list = existingOptionsByQuestion.get(qId) ?? [];
          list.push(optId);
          existingOptionsByQuestion.set(qId, list);
        }

        const seenQuestionIds = new Set<number>();
        const seenOptionIds = new Set<number>();

        for (const q of resolvedQuestions) {
          if (q.id !== undefined) {
            if (!existingQuestionIds.has(q.id)) {
              return { status: 'invalid', message: `Question ID ${q.id} does not belong to this poll.` };
            }
            if (seenQuestionIds.has(q.id)) {
              return { status: 'invalid', message: `Duplicate question ID ${q.id}.` };
            }
            seenQuestionIds.add(q.id);
          }

          for (const opt of q.options) {
            const optId = typeof opt === 'string' ? undefined : opt.id;
            if (optId !== undefined) {
              if (q.id === undefined) {
                return {
                  status: 'invalid',
                  message: `Option ID ${optId} cannot be attached to a new question.`,
                };
              }
              const ownerQId = existingOptionToQuestion.get(optId);
              if (ownerQId !== q.id) {
                return {
                  status: 'invalid',
                  message: `Option ID ${optId} does not belong to question ${q.id}.`,
                };
              }
              if (seenOptionIds.has(optId)) {
                return { status: 'invalid', message: `Duplicate option ID ${optId}.` };
              }
              seenOptionIds.add(optId);
            }
          }
        }

        // Delete removed questions (cascades to their options and votes)
        const removedQuestionIds = [...existingQuestionIds].filter((id) => !seenQuestionIds.has(id));
        if (removedQuestionIds.length > 0) {
          await tx`
            DELETE FROM questions
            WHERE poll_id = ${pollId} AND id = ANY(${tx.array(removedQuestionIds, 'INT4')})
          `;
        }

        for (let qIndex = 0; qIndex < resolvedQuestions.length; qIndex += 1) {
          const q = resolvedQuestions[qIndex];
          const isRequired = qIndex === 0 ? true : q.required !== false;

          if (q.id !== undefined) {
            await tx`
              UPDATE questions
              SET question = ${q.question},
                  allow_multiple = ${Boolean(q.allowMultiple)},
                  required = ${isRequired},
                  position = ${qIndex}
              WHERE id = ${q.id} AND poll_id = ${pollId}
            `;

            const keptOptIds = new Set<number>();
            for (const opt of q.options) {
              if (typeof opt !== 'string' && opt.id !== undefined) {
                keptOptIds.add(opt.id);
              }
            }
            const existingOptIds = existingOptionsByQuestion.get(q.id) ?? [];
            const removedOptIds = existingOptIds.filter((id) => !keptOptIds.has(id));
            if (removedOptIds.length > 0) {
              await tx`
                DELETE FROM options
                WHERE poll_id = ${pollId}
                  AND question_id = ${q.id}
                  AND id = ANY(${tx.array(removedOptIds, 'INT4')})
              `;
            }

            for (let optIndex = 0; optIndex < q.options.length; optIndex += 1) {
              const opt = q.options[optIndex];
              const optId = typeof opt === 'string' ? undefined : opt.id;
              const label = typeof opt === 'string' ? opt : opt.label;
              const details = typeof opt === 'string' ? '' : opt.details || '';
              const url = typeof opt === 'string' ? '' : opt.url || '';

              if (optId !== undefined) {
                await tx`
                  UPDATE options
                  SET label = ${label},
                      details = ${details},
                      url = ${url},
                      position = ${optIndex}
                  WHERE id = ${optId} AND question_id = ${q.id} AND poll_id = ${pollId}
                `;
              } else {
                await tx`
                  INSERT INTO options (poll_id, question_id, label, details, url, position)
                  VALUES (${pollId}, ${q.id}, ${label}, ${details}, ${url}, ${optIndex})
                `;
              }
            }
          } else {
            const qRows = (await tx`
              INSERT INTO questions (poll_id, question, allow_multiple, required, position)
              VALUES (${pollId}, ${q.question}, ${Boolean(q.allowMultiple)}, ${isRequired}, ${qIndex})
              RETURNING id
            `) as Array<{ id: number }>;
            const questionId = Number(qRows[0].id);

            for (let optIndex = 0; optIndex < q.options.length; optIndex += 1) {
              const opt = q.options[optIndex];
              const label = typeof opt === 'string' ? opt : opt.label;
              const details = typeof opt === 'string' ? '' : opt.details || '';
              const url = typeof opt === 'string' ? '' : opt.url || '';
              await tx`
                INSERT INTO options (poll_id, question_id, label, details, url, position)
                VALUES (${pollId}, ${questionId}, ${label}, ${details}, ${url}, ${optIndex})
              `;
            }
          }
        }

        const wasSingleMatchingTitle =
          existingQuestionRows.length === 1 &&
          resolvedQuestions.length === 1 &&
          poll.question === existingQuestionRows[0].question;
        const newTitle =
          question !== undefined
            ? question.trim() || resolvedQuestions[0].question
            : wasSingleMatchingTitle
              ? resolvedQuestions[0].question
              : poll.question;
        const newDescription = description !== undefined ? description : poll.description;
        const newAllowMultiple = Boolean(resolvedQuestions[0].allowMultiple);

        await tx`
          UPDATE polls
          SET question = ${newTitle},
              description = ${newDescription},
              allow_multiple = ${newAllowMultiple}
          WHERE id = ${pollId}
        `;
      } else {
        // Metadata-only update (title, description, and/or single-question allowMultiple)
        if (allowMultiple !== undefined && existingQuestionRows.length > 1) {
          return {
            status: 'invalid',
            message: 'This is a multi-question poll; set `allowMultiple` on each item in `questions`.',
          };
        }

        const newTitle = question !== undefined ? question.trim() : poll.question;
        if (!newTitle) {
          return { status: 'invalid', message: 'Please enter a poll question.' };
        }
        const newDescription = description !== undefined ? description : poll.description;
        const newAllowMultiple =
          allowMultiple !== undefined ? allowMultiple : Boolean(poll.allow_multiple);

        await tx`
          UPDATE polls
          SET question = ${newTitle},
              description = ${newDescription},
              allow_multiple = ${newAllowMultiple}
          WHERE id = ${pollId}
        `;

        if (existingQuestionRows.length === 1) {
          const onlyQ = existingQuestionRows[0];
          const updatedQText = question !== undefined ? newTitle : onlyQ.question;
          const updatedQAllowMultiple =
            allowMultiple !== undefined ? allowMultiple : Boolean(onlyQ.allow_multiple);
          await tx`
            UPDATE questions
            SET question = ${updatedQText},
                allow_multiple = ${updatedQAllowMultiple}
            WHERE id = ${onlyQ.id} AND poll_id = ${pollId}
          `;
        }
      }

      return { status: 'ok' };
    }
  );

  if (outcome.status !== 'ok') {
    return outcome;
  }

  const updated = await getPoll(pollId);
  if (!updated) {
    return { status: 'not_found' };
  }
  return { status: 'ok', poll: updated };
}

export async function getPoll(
  id: string,
  voterContext: VoterContext | null = null
): Promise<PollRecord | null> {
  const pollRows = (await sql`
    SELECT id, question, description, allow_multiple, created_at
    FROM polls
    WHERE id = ${id}
  `) as PollRow[];

  const poll = pollRows[0];
  if (!poll) return null;

  const questionRows = (await sql`
    SELECT id, poll_id, question, allow_multiple, required, position
    FROM questions
    WHERE poll_id = ${id}
    ORDER BY position ASC, id ASC
  `) as QuestionRow[];

  const optionRows = (await sql`
    SELECT
      o.id,
      o.question_id,
      o.label,
      o.details,
      o.url,
      o.position,
      COUNT(v.id)::int AS votes
    FROM options o
    LEFT JOIN votes v ON v.option_id = o.id
    WHERE o.poll_id = ${id}
    GROUP BY o.id
    ORDER BY o.position ASC, o.id ASC
  `) as OptionWithVotesRow[];

  const voterCountRows = (await sql`
    SELECT COUNT(*)::int AS count FROM voter_records WHERE poll_id = ${id}
  `) as CountRow[];

  const totalVoters = Number(voterCountRows[0]?.count ?? 0);
  const totalVotes = optionRows.reduce((sum, row) => sum + Number(row.votes), 0);

  let hasVoted = false;
  let votedOptionIds: number[] = [];
  let matchedToken: string | null = null;
  // Only a cookie-token match marks a voter as "you"; an IP match still counts as voted.
  let cookieToken: string | null = null;

  if (voterContext) {
    const { voterToken, ipHash, enforceIp = true } = voterContext;

    if (voterToken) {
      const byTokenRows = (await sql`
        SELECT voter_token
        FROM voter_records
        WHERE poll_id = ${id} AND voter_token = ${voterToken}
      `) as VoterTokenRow[];
      const byToken = byTokenRows[0];
      if (byToken) {
        hasVoted = true;
        matchedToken = byToken.voter_token;
        cookieToken = byToken.voter_token;
      }
    }

    if (!hasVoted && enforceIp && ipHash) {
      const byIpRows = (await sql`
        SELECT voter_token
        FROM voter_records
        WHERE poll_id = ${id} AND ip_hash = ${ipHash}
        LIMIT 1
      `) as VoterTokenRow[];
      const byIp = byIpRows[0];
      if (byIp) {
        hasVoted = true;
        matchedToken = byIp.voter_token;
      }
    }

    if (matchedToken) {
      const votedRows = (await sql`
        SELECT option_id
        FROM votes
        WHERE poll_id = ${id} AND voter_token = ${matchedToken}
      `) as OptionIdRow[];
      votedOptionIds = votedRows.map((r) => Number(r.option_id));
    }
  }

  const voterRows = (await sql`
    SELECT voter_token, voter_name
    FROM voter_records
    WHERE poll_id = ${id}
    ORDER BY created_at ASC, voter_token ASC
  `) as VoterRecordRow[];

  const voteRows = (await sql`
    SELECT voter_token, option_id
    FROM votes
    WHERE poll_id = ${id}
    ORDER BY id ASC
  `) as VoterVoteRow[];

  const optionIdsByToken = new Map<string, number[]>();
  for (const row of voteRows) {
    const list = optionIdsByToken.get(row.voter_token) ?? [];
    list.push(Number(row.option_id));
    optionIdsByToken.set(row.voter_token, list);
  }
  const voters: PollVoterRecord[] = voterRows.map((row) => ({
    name: row.voter_name,
    optionIds: optionIdsByToken.get(row.voter_token) ?? [],
    isYou: cookieToken !== null && row.voter_token === cookieToken,
  }));

  const optionsByQuestion = new Map<number, OptionWithVotesRow[]>();
  const optionToQuestion = new Map<number, number>();
  for (const row of optionRows) {
    const qid = Number(row.question_id);
    optionToQuestion.set(Number(row.id), qid);
    const list = optionsByQuestion.get(qid) ?? [];
    list.push(row);
    optionsByQuestion.set(qid, list);
  }

  // Count distinct voters who answered each question
  const answeredVotersByQuestion = new Map<number, Set<string>>();
  for (const row of voteRows) {
    const qid = optionToQuestion.get(Number(row.option_id));
    if (qid === undefined) continue;
    let set = answeredVotersByQuestion.get(qid);
    if (!set) {
      set = new Set<string>();
      answeredVotersByQuestion.set(qid, set);
    }
    set.add(row.voter_token);
  }

  const questions: PollQuestionRecord[] = questionRows.map((qRow) => {
    const qId = Number(qRow.id);
    const qAllowMultiple = Boolean(qRow.allow_multiple);
    const qRequired = qRow.position === 0 ? true : Boolean(qRow.required);
    const qOptionRows = optionsByQuestion.get(qId) ?? [];
    const qTotalVotes = qOptionRows.reduce((sum, r) => sum + Number(r.votes), 0);
    const answeredCount = answeredVotersByQuestion.get(qId)?.size ?? 0;
    const unansweredVotes = Math.max(0, totalVoters - answeredCount);
    const denominator = qAllowMultiple ? totalVoters : qTotalVotes + unansweredVotes;
    const unansweredPercentage =
      denominator > 0 ? Math.round((unansweredVotes / denominator) * 1000) / 10 : 0;

    return {
      id: qId,
      question: qRow.question,
      allowMultiple: qAllowMultiple,
      required: qRequired,
      totalVotes: qTotalVotes,
      unansweredVotes,
      unansweredPercentage,
      options: qOptionRows.map((row) => {
        const count = Number(row.votes);
        const percentage = denominator > 0 ? Math.round((count / denominator) * 1000) / 10 : 0;
        return {
          id: Number(row.id),
          questionId: qId,
          label: row.label,
          details: row.details || '',
          url: row.url || '',
          votes: count,
          percentage,
        };
      }),
    };
  });

  const flatOptions: PollOptionRecord[] = questions.flatMap((q) => q.options);

  return {
    id: poll.id,
    question: poll.question,
    description: poll.description,
    allowMultiple: Boolean(poll.allow_multiple),
    createdAt: poll.created_at,
    totalVoters,
    totalVotes,
    hasVoted,
    votedOptionIds,
    voters,
    options: flatOptions,
    questions,
  };
}

export async function listRecentPolls(limit = 12): Promise<RecentPollRecord[]> {
  const rows = (await sql`
    SELECT
      p.id,
      p.question,
      p.allow_multiple,
      p.created_at,
      (SELECT COUNT(*)::int FROM questions q WHERE q.poll_id = p.id) AS question_count,
      (SELECT COUNT(*)::int FROM options o WHERE o.poll_id = p.id) AS option_count,
      (SELECT COUNT(*)::int FROM voter_records vr WHERE vr.poll_id = p.id) AS total_voters
    FROM polls p
    ORDER BY p.created_at DESC
    LIMIT ${limit}
  `) as RecentPollRow[];

  if (rows.length === 0) return [];

  const pollIds = rows.map((r) => r.id);
  const optionVoteRows = (await sql`
    SELECT
      o.poll_id,
      COUNT(v.id)::int AS votes
    FROM options o
    INNER JOIN questions q ON q.id = o.question_id AND q.position = 0
    LEFT JOIN votes v ON v.option_id = o.id
    WHERE o.poll_id = ANY(${sql.array(pollIds, 'TEXT')})
    GROUP BY o.id
    ORDER BY o.poll_id ASC, o.position ASC
  `) as Array<{ poll_id: string; votes: number | string }>;

  const votesByPoll = new Map<string, number[]>();
  for (const row of optionVoteRows) {
    const list = votesByPoll.get(row.poll_id) ?? [];
    list.push(Number(row.votes));
    votesByPoll.set(row.poll_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    question: row.question,
    allowMultiple: Boolean(row.allow_multiple),
    createdAt: row.created_at,
    questionCount: Math.max(1, Number(row.question_count)),
    optionCount: Number(row.option_count),
    totalVoters: Number(row.total_voters),
    optionVotes: votesByPoll.get(row.id) ?? [],
  }));
}

type ValidateVoteResult =
  | { valid: false; message: string }
  | { valid: true; uniqueOptionIds: number[] };

async function validateVoteOptions(
  client: SQL,
  poll: PollAllowMultipleRow,
  optionIds: unknown[]
): Promise<ValidateVoteResult> {
  const uniqueOptionIds = [...new Set(optionIds.map(Number).filter(Number.isInteger))];
  if (uniqueOptionIds.length === 0) {
    return { valid: false, message: 'Select at least one option.' };
  }

  const questionRows = (await client`
    SELECT id, allow_multiple, required, position
    FROM questions
    WHERE poll_id = ${poll.id}
    ORDER BY position ASC
  `) as Array<{
    id: number;
    allow_multiple: boolean;
    required: boolean;
    position: number;
  }>;

  const optionRows = (await client`
    SELECT id, question_id
    FROM options
    WHERE poll_id = ${poll.id}
  `) as OptionQuestionRow[];

  const optionToQuestion = new Map<number, number>();
  for (const row of optionRows) {
    optionToQuestion.set(Number(row.id), Number(row.question_id));
  }

  const selectedByQuestion = new Map<number, number[]>();
  for (const optId of uniqueOptionIds) {
    const qId = optionToQuestion.get(optId);
    if (qId === undefined) {
      return { valid: false, message: 'One or more selected options are invalid.' };
    }
    const list = selectedByQuestion.get(qId) ?? [];
    list.push(optId);
    selectedByQuestion.set(qId, list);
  }

  const isMultiQuestion = questionRows.length > 1;
  for (const q of questionRows) {
    const picked = selectedByQuestion.get(Number(q.id)) ?? [];
    const isRequired = q.position === 0 ? true : Boolean(q.required);
    if (isRequired && picked.length === 0) {
      return {
        valid: false,
        message: isMultiQuestion
          ? 'Please answer all required questions.'
          : 'Select at least one option.',
      };
    }
    if (!q.allow_multiple && picked.length > 1) {
      return {
        valid: false,
        message: isMultiQuestion
          ? 'Each single-choice question only allows selecting one option.'
          : 'This poll only allows selecting one option.',
      };
    }
  }

  return { valid: true, uniqueOptionIds };
}

export async function recordVote({
  pollId,
  optionIds,
  voterToken,
  voterName,
  ipHash,
  enforceIp = true,
}: RecordVoteParams): Promise<RecordVoteResult> {
  const normalizedName = normalizeVoterName(voterName);
  if (!normalizedName.valid) {
    return { status: 'invalid', message: normalizedName.message };
  }

  const now = new Date().toISOString();

  const outcome = await sql.begin(
    async (
      tx
    ): Promise<
      | { status: 'not_found' }
      | { status: 'invalid'; message: string }
      | { status: 'duplicate' }
      | { status: 'name_taken'; message: string }
      | { status: 'ok' }
    > => {
      const pollRows = (await tx`
        SELECT id, allow_multiple
        FROM polls
        WHERE id = ${pollId}
        FOR UPDATE
      `) as PollAllowMultipleRow[];
      const poll = pollRows[0];
      if (!poll) {
        return { status: 'not_found' };
      }

      const validation = await validateVoteOptions(tx, poll, optionIds);
      if (!validation.valid) {
        return { status: 'invalid', message: validation.message };
      }
      const { uniqueOptionIds } = validation;

      const existingByToken = (await tx`
        SELECT 1
        FROM voter_records
        WHERE poll_id = ${pollId} AND voter_token = ${voterToken}
        LIMIT 1
      `) as unknown[];

      const existingByIp = enforceIp
        ? ((await tx`
            SELECT 1
            FROM voter_records
            WHERE poll_id = ${pollId} AND ip_hash = ${ipHash}
            LIMIT 1
          `) as unknown[])
        : [];

      if (existingByToken.length > 0 || existingByIp.length > 0) {
        return { status: 'duplicate' };
      }

      const nameTaken = (await tx`
        SELECT 1
        FROM voter_records
        WHERE poll_id = ${pollId} AND voter_name_key = ${normalizedName.key}
        LIMIT 1
      `) as unknown[];
      if (nameTaken.length > 0) {
        return { status: 'name_taken', message: NAME_TAKEN_MESSAGE };
      }

      await tx`
        INSERT INTO voter_records (poll_id, voter_token, ip_hash, created_at, voter_name, voter_name_key)
        VALUES (${pollId}, ${voterToken}, ${ipHash}, ${now}, ${normalizedName.name}, ${normalizedName.key})
      `;

      for (const optId of uniqueOptionIds) {
        await tx`
          INSERT INTO votes (poll_id, option_id, voter_token, created_at)
          VALUES (${pollId}, ${optId}, ${voterToken}, ${now})
        `;
      }

      return { status: 'ok' };
    }
  );

  if (outcome.status === 'duplicate') {
    return {
      status: 'duplicate',
      poll: await getPoll(pollId, { voterToken, ipHash, enforceIp }),
    };
  }
  if (outcome.status !== 'ok') {
    return outcome;
  }

  return {
    status: 'ok',
    poll: await getPoll(pollId, { voterToken, ipHash, enforceIp }),
    actorName: normalizedName.name,
  };
}

export async function updateVote({
  pollId,
  optionIds,
  voterToken,
  ipHash,
  enforceIp = true,
}: VoteParams): Promise<UpdateVoteResult> {
  const now = new Date().toISOString();

  const outcome = await sql.begin(
    async (
      tx
    ): Promise<
      | { status: 'not_found' }
      | { status: 'invalid'; message: string }
      | { status: 'not_voted'; message: string }
      | { status: 'ok'; actorName: string }
    > => {
      const pollRows = (await tx`
        SELECT id, allow_multiple
        FROM polls
        WHERE id = ${pollId}
        FOR UPDATE
      `) as PollAllowMultipleRow[];
      const poll = pollRows[0];
      if (!poll) {
        return { status: 'not_found' };
      }

      const validation = await validateVoteOptions(tx, poll, optionIds);
      if (!validation.valid) {
        return { status: 'invalid', message: validation.message };
      }
      const { uniqueOptionIds } = validation;

      let matchedToken: string | null = null;
      let actorName = '';

      if (voterToken) {
        const existingByTokenRows = (await tx`
          SELECT voter_token, voter_name
          FROM voter_records
          WHERE poll_id = ${pollId} AND voter_token = ${voterToken}
          LIMIT 1
        `) as VoterRecordRow[];
        const existingByToken = existingByTokenRows[0];
        if (existingByToken) {
          matchedToken = existingByToken.voter_token;
          actorName = existingByToken.voter_name || '';
        }
      }

      // Known, pre-existing and accepted: on a shared network (same IP hash) an IP-matched edit
      // can overwrite another person's vote. Set ENFORCE_IP_DEDUP=false to disable this matching.
      if (!matchedToken && enforceIp && ipHash) {
        const existingByIpRows = (await tx`
          SELECT voter_token, voter_name
          FROM voter_records
          WHERE poll_id = ${pollId} AND ip_hash = ${ipHash}
          LIMIT 1
        `) as VoterRecordRow[];
        const existingByIp = existingByIpRows[0];
        if (existingByIp) {
          matchedToken = existingByIp.voter_token;
          actorName = existingByIp.voter_name || '';
        }
      }

      if (!matchedToken) {
        return { status: 'not_voted', message: 'You have not voted on this poll yet.' };
      }

      await tx`
        DELETE FROM votes
        WHERE poll_id = ${pollId} AND voter_token = ${matchedToken}
      `;

      for (const optId of uniqueOptionIds) {
        await tx`
          INSERT INTO votes (poll_id, option_id, voter_token, created_at)
          VALUES (${pollId}, ${optId}, ${matchedToken}, ${now})
        `;
      }

      return { status: 'ok', actorName };
    }
  );

  if (outcome.status !== 'ok') {
    return outcome;
  }

  return {
    status: 'ok',
    poll: await getPoll(pollId, { voterToken, ipHash, enforceIp }),
    actorName: outcome.actorName,
  };
}
