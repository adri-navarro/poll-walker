import type {
  CreatePollParams,
  PollOptionInput,
  PollQuestionInput,
  UpdatePollOptionInput,
  UpdatePollQuestionInput,
} from './db.ts';

export type NormalizeUrlResult =
  | { url: string; error?: undefined }
  | { url?: undefined; error: string };

export function normalizeOptionUrl(rawUrl: unknown): NormalizeUrlResult {
  if (typeof rawUrl !== 'string') return { url: '' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { url: '' };
  if (trimmed.length > 500) {
    return { error: 'Option links must be 500 characters or fewer.' };
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { error: 'Option links must use http:// or https://.' };
    }
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return { error: `Invalid link URL: "${trimmed}".` };
    }
    return { url: parsed.toString() };
  } catch {
    return { error: `Invalid link URL: "${trimmed}".` };
  }
}

export function parseAndValidateOptions(
  rawOptions: unknown[]
): { options: PollOptionInput[]; error?: undefined } | { options?: undefined; error: string } {
  const cleanedOptions: PollOptionInput[] = [];
  for (const opt of rawOptions) {
    const optObj =
      typeof opt === 'object' && opt !== null ? (opt as Record<string, unknown>) : null;
    const label =
      typeof opt === 'string'
        ? opt.trim()
        : typeof optObj?.label === 'string'
          ? optObj.label.trim()
          : '';
    if (!label) continue;

    if (label.length > 160) {
      return { error: 'Each option must be 160 characters or fewer.' };
    }

    const details = typeof optObj?.details === 'string' ? optObj.details.trim() : '';
    if (details.length > 240) {
      return { error: 'Option details must be 240 characters or fewer.' };
    }

    const rawUrl = typeof optObj?.url === 'string' ? optObj.url : '';
    const normalized = normalizeOptionUrl(rawUrl);
    if (normalized.error) {
      return { error: normalized.error };
    }

    cleanedOptions.push({ label, details, url: normalized.url });
  }

  if (cleanedOptions.length < 2) {
    return { error: 'Please provide at least 2 poll options.' };
  }
  if (cleanedOptions.length > 12) {
    return { error: 'A poll can have at most 12 options.' };
  }

  return { options: cleanedOptions };
}

export type ValidateCreatePollResult =
  | { data: CreatePollParams; error?: undefined }
  | { data?: undefined; error: string };

export function validateCreatePollInput(body: Record<string, unknown>): ValidateCreatePollResult {
  const rawTitle = typeof body.question === 'string' ? body.question.trim() : '';
  const rawDescription = typeof body.description === 'string' ? body.description.trim() : '';

  if (rawTitle.length > 280) {
    return { error: 'Question must be 280 characters or fewer.' };
  }
  if (rawDescription.length > 500) {
    return { error: 'Description must be 500 characters or fewer.' };
  }

  const rawQuestions = Array.isArray(body.questions) ? body.questions : null;
  const cleanedQuestions: PollQuestionInput[] = [];

  if (rawQuestions && rawQuestions.length > 0) {
    if (rawQuestions.length > 10) {
      return { error: 'A poll can have at most 10 questions.' };
    }
    for (const item of rawQuestions) {
      const qObj =
        typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : null;
      const qText = typeof qObj?.question === 'string' ? qObj.question.trim() : '';
      if (!qText) {
        return { error: 'Please enter a poll question.' };
      }
      if (qText.length > 280) {
        return { error: 'Question must be 280 characters or fewer.' };
      }
      const rawOpts = Array.isArray(qObj?.options) ? qObj.options : [];
      const parsed = parseAndValidateOptions(rawOpts);
      if (parsed.error !== undefined) {
        return { error: parsed.error };
      }
      cleanedQuestions.push({
        question: qText,
        allowMultiple: Boolean(qObj?.allowMultiple),
        required: cleanedQuestions.length === 0 ? true : Boolean(qObj?.required),
        options: parsed.options,
      });
    }
  } else {
    if (!rawTitle) {
      return { error: 'Please enter a poll question.' };
    }
    const rawOptions: unknown[] = Array.isArray(body.options) ? body.options : [];
    const parsed = parseAndValidateOptions(rawOptions);
    if (parsed.error !== undefined) {
      return { error: parsed.error };
    }
    cleanedQuestions.push({
      question: rawTitle,
      allowMultiple: Boolean(body.allowMultiple),
      options: parsed.options,
    });
  }

  return {
    data: {
      question: rawTitle || cleanedQuestions[0].question,
      description: rawDescription,
      questions: cleanedQuestions,
    },
  };
}

export interface ValidatedUpdatePollData {
  question?: string;
  description?: string;
  allowMultiple?: boolean;
  options?: UpdatePollOptionInput[];
  questions?: UpdatePollQuestionInput[];
}

export type ValidateUpdatePollResult =
  | { data: ValidatedUpdatePollData; error?: undefined }
  | { data?: undefined; error: string };

function parsePositiveIntId(raw: unknown, label: string): { id?: number; error?: string } {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) {
    return { error: `Invalid ${label} ID.` };
  }
  return { id: raw };
}

function parseAndValidateUpdateOptions(
  rawOptions: unknown[]
): { options: UpdatePollOptionInput[]; error?: undefined } | { options?: undefined; error: string } {
  const cleanedOptions: UpdatePollOptionInput[] = [];
  for (const opt of rawOptions) {
    const optObj =
      typeof opt === 'object' && opt !== null ? (opt as Record<string, unknown>) : null;
    const label =
      typeof opt === 'string'
        ? opt.trim()
        : typeof optObj?.label === 'string'
          ? optObj.label.trim()
          : '';
    if (!label) continue;

    if (label.length > 160) {
      return { error: 'Each option must be 160 characters or fewer.' };
    }

    const details = typeof optObj?.details === 'string' ? optObj.details.trim() : '';
    if (details.length > 240) {
      return { error: 'Option details must be 240 characters or fewer.' };
    }

    const rawUrl = typeof optObj?.url === 'string' ? optObj.url : '';
    const normalized = normalizeOptionUrl(rawUrl);
    if (normalized.error) {
      return { error: normalized.error };
    }

    const parsedId = parsePositiveIntId(optObj?.id, 'option');
    if (parsedId.error) {
      return { error: parsedId.error };
    }

    cleanedOptions.push({
      ...(parsedId.id !== undefined ? { id: parsedId.id } : {}),
      label,
      details,
      url: normalized.url,
    });
  }

  if (cleanedOptions.length < 2) {
    return { error: 'Please provide at least 2 poll options.' };
  }
  if (cleanedOptions.length > 12) {
    return { error: 'A poll can have at most 12 options.' };
  }

  return { options: cleanedOptions };
}

export function validateUpdatePollInput(body: Record<string, unknown>): ValidateUpdatePollResult {
  const data: ValidatedUpdatePollData = {};
  let hasChanges = false;

  if (body.question !== undefined) {
    if (typeof body.question !== 'string') {
      return { error: 'Question must be a string.' };
    }
    const trimmed = body.question.trim();
    if (trimmed.length > 280) {
      return { error: 'Question must be 280 characters or fewer.' };
    }
    data.question = trimmed;
    hasChanges = true;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      return { error: 'Description must be a string.' };
    }
    const trimmed = body.description.trim();
    if (trimmed.length > 500) {
      return { error: 'Description must be 500 characters or fewer.' };
    }
    data.description = trimmed;
    hasChanges = true;
  }

  if (body.allowMultiple !== undefined) {
    if (typeof body.allowMultiple !== 'boolean') {
      return { error: 'allowMultiple must be a boolean.' };
    }
    data.allowMultiple = body.allowMultiple;
    hasChanges = true;
  }

  if (body.questions !== undefined) {
    if (!Array.isArray(body.questions) || body.questions.length === 0) {
      return { error: 'Questions must be a non-empty array.' };
    }
    if (body.questions.length > 10) {
      return { error: 'A poll can have at most 10 questions.' };
    }

    const cleanedQuestions: UpdatePollQuestionInput[] = [];
    for (const item of body.questions) {
      const qObj =
        typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : null;
      const qText = typeof qObj?.question === 'string' ? qObj.question.trim() : '';
      if (!qText) {
        return { error: 'Please enter a poll question.' };
      }
      if (qText.length > 280) {
        return { error: 'Question must be 280 characters or fewer.' };
      }

      const parsedId = parsePositiveIntId(qObj?.id, 'question');
      if (parsedId.error) {
        return { error: parsedId.error };
      }

      const rawOpts = Array.isArray(qObj?.options) ? qObj.options : [];
      const parsedOpts = parseAndValidateUpdateOptions(rawOpts);
      if (parsedOpts.error !== undefined) {
        return { error: parsedOpts.error };
      }

      cleanedQuestions.push({
        ...(parsedId.id !== undefined ? { id: parsedId.id } : {}),
        question: qText,
        allowMultiple: Boolean(qObj?.allowMultiple),
        required: cleanedQuestions.length === 0 ? true : Boolean(qObj?.required),
        options: parsedOpts.options,
      });
    }

    data.questions = cleanedQuestions;
    hasChanges = true;
  } else if (body.options !== undefined) {
    if (!Array.isArray(body.options)) {
      return { error: 'Options must be an array.' };
    }
    const parsedOpts = parseAndValidateUpdateOptions(body.options);
    if (parsedOpts.error !== undefined) {
      return { error: parsedOpts.error };
    }
    data.options = parsedOpts.options;
    hasChanges = true;
  }

  if (!hasChanges) {
    return {
      error:
        'Provide at least one field to update (`question`, `description`, `allowMultiple`, `options`, or `questions`).',
    };
  }

  if (data.question === '' && !data.questions) {
    return { error: 'Please enter a poll question.' };
  }

  return { data };
}
