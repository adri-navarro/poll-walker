import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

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
}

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

interface TableInfoRow {
  name: string;
}

interface PollRow {
  id: string;
  question: string;
  description: string;
  allow_multiple: number;
  created_at: string;
}

interface PollAllowMultipleRow {
  id: string;
  allow_multiple: number;
}

interface QuestionRow {
  id: number;
  poll_id: string;
  question: string;
  allow_multiple: number;
  required: number;
  position: number;
}

interface OptionWithVotesRow {
  id: number;
  question_id: number;
  label: string;
  details: string;
  url: string;
  position: number;
  votes: number;
}

interface OptionQuestionRow {
  id: number;
  question_id: number;
}

interface CountRow {
  count: number;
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
  allow_multiple: number;
  created_at: string;
  question_count: number;
  option_count: number;
  total_voters: number;
}

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'polls.db');
const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS polls (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    allow_multiple INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    allow_multiple INTEGER NOT NULL DEFAULT 0,
    required INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_questions_poll
    ON questions (poll_id, position);

  CREATE TABLE IF NOT EXISTS options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    question_id INTEGER REFERENCES questions(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS voter_records (
    poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    voter_token TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (poll_id, voter_token)
  );

  CREATE INDEX IF NOT EXISTS idx_voter_records_poll_ip
    ON voter_records (poll_id, ip_hash);

  CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    option_id INTEGER NOT NULL REFERENCES options(id) ON DELETE CASCADE,
    voter_token TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_votes_poll_option
    ON votes (poll_id, option_id);
`);

// Migrate existing databases that were created before option details/url existed
// and before voter names existed
const optionColumns = new Set(
  (db.prepare('PRAGMA table_info(options)').all() as unknown as TableInfoRow[]).map(
    (col) => col.name
  )
);
const voterColumns = new Set(
  (db.prepare('PRAGMA table_info(voter_records)').all() as unknown as TableInfoRow[]).map(
    (col) => col.name
  )
);
if (!optionColumns.has('details')) {
  db.exec("ALTER TABLE options ADD COLUMN details TEXT NOT NULL DEFAULT ''");
}
if (!optionColumns.has('url')) {
  db.exec("ALTER TABLE options ADD COLUMN url TEXT NOT NULL DEFAULT ''");
}
if (!optionColumns.has('question_id')) {
  db.exec('ALTER TABLE options ADD COLUMN question_id INTEGER REFERENCES questions(id) ON DELETE CASCADE');
}
const questionColumns = new Set(
  (db.prepare('PRAGMA table_info(questions)').all() as unknown as TableInfoRow[]).map(
    (col) => col.name
  )
);
if (!questionColumns.has('required')) {
  db.exec('ALTER TABLE questions ADD COLUMN required INTEGER NOT NULL DEFAULT 1');
}

// Backfill existing single-question polls into the questions table
{
  const legacyPolls = db
    .prepare(
      'SELECT id, question, allow_multiple FROM polls WHERE NOT EXISTS (SELECT 1 FROM questions q WHERE q.poll_id = polls.id)'
    )
    .all() as unknown as Array<{ id: string; question: string; allow_multiple: number }>;

  if (legacyPolls.length > 0) {
    const insertQ = db.prepare(
      'INSERT INTO questions (poll_id, question, allow_multiple, position) VALUES (?, ?, ?, 0)'
    );
    const linkOpts = db.prepare(
      'UPDATE options SET question_id = ? WHERE poll_id = ? AND question_id IS NULL'
    );
    db.exec('BEGIN');
    try {
      for (const p of legacyPolls) {
        const res = insertQ.run(p.id, p.question, p.allow_multiple);
        linkOpts.run(Number(res.lastInsertRowid), p.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

if (!voterColumns.has('voter_name')) {
  db.exec("ALTER TABLE voter_records ADD COLUMN voter_name TEXT NOT NULL DEFAULT ''");
}
if (!voterColumns.has('voter_name_key')) {
  db.exec("ALTER TABLE voter_records ADD COLUMN voter_name_key TEXT NOT NULL DEFAULT ''");
}
// Case-insensitive unique names per poll; legacy (nameless) rows have an empty key and are exempt.
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_voter_records_poll_name
    ON voter_records (poll_id, voter_name_key) WHERE voter_name_key <> ''
`);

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

// Secret key for IP hashing: env IP_HASH_SECRET if set, otherwise a random secret
// generated once and persisted next to the database file.
function loadIpHashSecret(): string {
  const fromEnv = process.env.IP_HASH_SECRET;
  if (fromEnv) return fromEnv;

  const secretPath = path.join(path.dirname(dbPath), 'ip_hash_secret');
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing) return existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  const secret = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretPath, secret, { mode: 0o600, flag: 'wx' });
    return secret;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }

  // Another process created the file but may not have written it yet: retry briefly.
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let attempt = 0; attempt < 10; attempt++) {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing) return existing;
    Atomics.wait(pause, 0, 0, 20);
  }
  throw new Error(`IP hash secret file ${secretPath} exists but is empty`);
}

const ipHashSecret = loadIpHashSecret();

export function hashIp(ip: string, pollId: string): string {
  if (!ipHashSecret) throw new Error('IP hash secret is empty');
  return crypto
    .createHmac('sha256', ipHashSecret)
    .update(`${pollId}:${ip || 'unknown'}`)
    .digest('hex');
}

// Deletes polls whose last activity (creation or latest vote) is older than the
// retention window. Options, votes and voter records go with them via ON DELETE CASCADE.
export function deleteExpiredPolls(retentionDays: number): number {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const result = db
    .prepare(`
      DELETE FROM polls
      WHERE max(
        created_at,
        COALESCE((SELECT MAX(created_at) FROM votes WHERE votes.poll_id = polls.id), ''),
        COALESCE((SELECT MAX(created_at) FROM voter_records WHERE voter_records.poll_id = polls.id), '')
      ) < ?
    `)
    .run(cutoff);
  return Number(result.changes);
}

export function createPoll({
  question,
  description = '',
  options = [],
  allowMultiple = false,
  questions,
}: CreatePollParams): PollRecord | null {
  const now = new Date().toISOString();
  let id = generatePollId();

  const checkStmt = db.prepare('SELECT 1 FROM polls WHERE id = ?');
  while (checkStmt.get(id)) {
    id = generatePollId();
  }

  const questionList: PollQuestionInput[] =
    questions && questions.length > 0
      ? questions
      : [{ question, allowMultiple, options }];

  const pollTitle = question.trim() || questionList[0].question.trim();
  const pollAllowMultiple = Boolean(questionList[0]?.allowMultiple);

  const insertPoll = db.prepare(
    'INSERT INTO polls (id, question, description, allow_multiple, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertQuestion = db.prepare(
    'INSERT INTO questions (poll_id, question, allow_multiple, required, position) VALUES (?, ?, ?, ?, ?)'
  );
  const insertOption = db.prepare(
    'INSERT INTO options (poll_id, question_id, label, details, url, position) VALUES (?, ?, ?, ?, ?, ?)'
  );

  db.exec('BEGIN');
  try {
    insertPoll.run(id, pollTitle, description, pollAllowMultiple ? 1 : 0, now);
    questionList.forEach((q, qIndex) => {
      const isRequired = qIndex === 0 ? true : q.required !== false;
      const qRes = insertQuestion.run(
        id,
        q.question,
        q.allowMultiple ? 1 : 0,
        isRequired ? 1 : 0,
        qIndex
      );
      const questionId = Number(qRes.lastInsertRowid);
      q.options.forEach((option, index) => {
        const label = typeof option === 'string' ? option : option.label;
        const details = typeof option === 'string' ? '' : option.details || '';
        const url = typeof option === 'string' ? '' : option.url || '';
        insertOption.run(id, questionId, label, details, url, index);
      });
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getPoll(id);
}

export function getPoll(id: string, voterContext: VoterContext | null = null): PollRecord | null {
  const poll = db
    .prepare('SELECT id, question, description, allow_multiple, created_at FROM polls WHERE id = ?')
    .get(id) as PollRow | undefined;

  if (!poll) return null;

  const questionRows = db
    .prepare(
      'SELECT id, poll_id, question, allow_multiple, required, position FROM questions WHERE poll_id = ? ORDER BY position ASC, id ASC'
    )
    .all(id) as unknown as QuestionRow[];

  const optionRows = db
    .prepare(`
      SELECT
        o.id,
        o.question_id,
        o.label,
        o.details,
        o.url,
        o.position,
        COUNT(v.id) AS votes
      FROM options o
      LEFT JOIN votes v ON v.option_id = o.id
      WHERE o.poll_id = ?
      GROUP BY o.id
      ORDER BY o.position ASC, o.id ASC
    `)
    .all(id) as unknown as OptionWithVotesRow[];

  const voterCountRow = db
    .prepare('SELECT COUNT(*) AS count FROM voter_records WHERE poll_id = ?')
    .get(id) as CountRow | undefined;

  const totalVoters = Number(voterCountRow?.count ?? 0);
  const totalVotes = optionRows.reduce((sum, row) => sum + Number(row.votes), 0);

  let hasVoted = false;
  let votedOptionIds: number[] = [];
  let matchedToken: string | null = null;
  // Only a cookie-token match marks a voter as "you"; an IP match still counts as voted.
  let cookieToken: string | null = null;

  if (voterContext) {
    const { voterToken, ipHash, enforceIp = true } = voterContext;

    if (voterToken) {
      const byToken = db
        .prepare('SELECT voter_token FROM voter_records WHERE poll_id = ? AND voter_token = ?')
        .get(id, voterToken) as VoterTokenRow | undefined;
      if (byToken) {
        hasVoted = true;
        matchedToken = byToken.voter_token;
        cookieToken = byToken.voter_token;
      }
    }

    if (!hasVoted && enforceIp && ipHash) {
      const byIp = db
        .prepare('SELECT voter_token FROM voter_records WHERE poll_id = ? AND ip_hash = ?')
        .get(id, ipHash) as VoterTokenRow | undefined;
      if (byIp) {
        hasVoted = true;
        matchedToken = byIp.voter_token;
      }
    }

    if (matchedToken) {
      const votedRows = db
        .prepare('SELECT option_id FROM votes WHERE poll_id = ? AND voter_token = ?')
        .all(id, matchedToken) as unknown as OptionIdRow[];
      votedOptionIds = votedRows.map((r) => Number(r.option_id));
    }
  }

  const voterRows = db
    .prepare(
      'SELECT voter_token, voter_name FROM voter_records WHERE poll_id = ? ORDER BY created_at ASC, rowid ASC'
    )
    .all(id) as unknown as VoterRecordRow[];
  const voteRows = db
    .prepare('SELECT voter_token, option_id FROM votes WHERE poll_id = ? ORDER BY id ASC')
    .all(id) as unknown as VoterVoteRow[];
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

export function listRecentPolls(limit = 12): RecentPollRecord[] {
  const rows = db
    .prepare(`
      SELECT
        p.id,
        p.question,
        p.allow_multiple,
        p.created_at,
        (SELECT COUNT(*) FROM questions q WHERE q.poll_id = p.id) AS question_count,
        (SELECT COUNT(*) FROM options o WHERE o.poll_id = p.id) AS option_count,
        (SELECT COUNT(*) FROM voter_records vr WHERE vr.poll_id = p.id) AS total_voters
      FROM polls p
      ORDER BY p.created_at DESC
      LIMIT ?
    `)
    .all(limit) as unknown as RecentPollRow[];

  if (rows.length === 0) return [];

  const pollIds = rows.map((r) => r.id);
  const placeholders = pollIds.map(() => '?').join(', ');
  const optionVoteRows = db
    .prepare(`
      SELECT
        o.poll_id,
        COUNT(v.id) AS votes
      FROM options o
      INNER JOIN questions q ON q.id = o.question_id AND q.position = 0
      LEFT JOIN votes v ON v.option_id = o.id
      WHERE o.poll_id IN (${placeholders})
      GROUP BY o.id
      ORDER BY o.poll_id ASC, o.position ASC
    `)
    .all(...pollIds) as unknown as Array<{ poll_id: string; votes: number }>;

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

function validateVoteOptions(poll: PollAllowMultipleRow, optionIds: unknown[]): ValidateVoteResult {
  const uniqueOptionIds = [...new Set(optionIds.map(Number).filter(Number.isInteger))];
  if (uniqueOptionIds.length === 0) {
    return { valid: false, message: 'Select at least one option.' };
  }

  const questionRows = db
    .prepare(
      'SELECT id, allow_multiple, required, position FROM questions WHERE poll_id = ? ORDER BY position ASC'
    )
    .all(poll.id) as unknown as Array<{
    id: number;
    allow_multiple: number;
    required: number;
    position: number;
  }>;

  const optionRows = db
    .prepare('SELECT id, question_id FROM options WHERE poll_id = ?')
    .all(poll.id) as unknown as OptionQuestionRow[];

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

export function recordVote({
  pollId,
  optionIds,
  voterToken,
  voterName,
  ipHash,
  enforceIp = true,
}: RecordVoteParams): RecordVoteResult {
  const poll = db
    .prepare('SELECT id, allow_multiple FROM polls WHERE id = ?')
    .get(pollId) as PollAllowMultipleRow | undefined;

  if (!poll) {
    return { status: 'not_found' };
  }

  const validation = validateVoteOptions(poll, optionIds);
  if (!validation.valid) {
    return { status: 'invalid', message: validation.message };
  }
  const { uniqueOptionIds } = validation;

  const normalizedName = normalizeVoterName(voterName);
  if (!normalizedName.valid) {
    return { status: 'invalid', message: normalizedName.message };
  }

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingByToken = db
      .prepare('SELECT 1 FROM voter_records WHERE poll_id = ? AND voter_token = ?')
      .get(pollId, voterToken);

    const existingByIp = enforceIp
      ? db
          .prepare('SELECT 1 FROM voter_records WHERE poll_id = ? AND ip_hash = ?')
          .get(pollId, ipHash)
      : null;

    if (existingByToken || existingByIp) {
      db.exec('ROLLBACK');
      return {
        status: 'duplicate',
        poll: getPoll(pollId, { voterToken, ipHash, enforceIp }),
      };
    }

    const nameTaken = db
      .prepare('SELECT 1 FROM voter_records WHERE poll_id = ? AND voter_name_key = ?')
      .get(pollId, normalizedName.key);
    if (nameTaken) {
      db.exec('ROLLBACK');
      return { status: 'name_taken', message: NAME_TAKEN_MESSAGE };
    }

    db.prepare(
      'INSERT INTO voter_records (poll_id, voter_token, ip_hash, created_at, voter_name, voter_name_key) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(pollId, voterToken, ipHash, now, normalizedName.name, normalizedName.key);

    const insertVote = db.prepare(
      'INSERT INTO votes (poll_id, option_id, voter_token, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const optId of uniqueOptionIds) {
      insertVote.run(pollId, optId, voterToken, now);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    status: 'ok',
    poll: getPoll(pollId, { voterToken, ipHash, enforceIp }),
    actorName: normalizedName.name,
  };
}

export function updateVote({
  pollId,
  optionIds,
  voterToken,
  ipHash,
  enforceIp = true,
}: VoteParams): UpdateVoteResult {
  const poll = db
    .prepare('SELECT id, allow_multiple FROM polls WHERE id = ?')
    .get(pollId) as PollAllowMultipleRow | undefined;

  if (!poll) {
    return { status: 'not_found' };
  }

  const validation = validateVoteOptions(poll, optionIds);
  if (!validation.valid) {
    return { status: 'invalid', message: validation.message };
  }
  const { uniqueOptionIds } = validation;

  const now = new Date().toISOString();

  let actorName = '';
  db.exec('BEGIN IMMEDIATE');
  try {
    let matchedToken: string | null = null;

    if (voterToken) {
      const existingByToken = db
        .prepare('SELECT voter_token, voter_name FROM voter_records WHERE poll_id = ? AND voter_token = ?')
        .get(pollId, voterToken) as VoterRecordRow | undefined;
      if (existingByToken) {
        matchedToken = existingByToken.voter_token;
        actorName = existingByToken.voter_name || '';
      }
    }

    // Known, pre-existing and accepted: on a shared network (same IP hash) an IP-matched edit
    // can overwrite another person's vote. Set ENFORCE_IP_DEDUP=false to disable this matching.
    if (!matchedToken && enforceIp && ipHash) {
      const existingByIp = db
        .prepare('SELECT voter_token, voter_name FROM voter_records WHERE poll_id = ? AND ip_hash = ?')
        .get(pollId, ipHash) as VoterRecordRow | undefined;
      if (existingByIp) {
        matchedToken = existingByIp.voter_token;
        actorName = existingByIp.voter_name || '';
      }
    }

    if (!matchedToken) {
      db.exec('ROLLBACK');
      return { status: 'not_voted', message: 'You have not voted on this poll yet.' };
    }

    db.prepare('DELETE FROM votes WHERE poll_id = ? AND voter_token = ?').run(pollId, matchedToken);

    const insertVote = db.prepare(
      'INSERT INTO votes (poll_id, option_id, voter_token, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const optId of uniqueOptionIds) {
      insertVote.run(pollId, optId, matchedToken, now);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    status: 'ok',
    poll: getPoll(pollId, { voterToken, ipHash, enforceIp }),
    actorName,
  };
}
