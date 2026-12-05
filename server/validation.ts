import type { CreatePollParams, PollOptionInput, PollQuestionInput } from './db.ts';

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
