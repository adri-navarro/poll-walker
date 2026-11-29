import { useState, type CSSProperties, type FormEvent } from 'react';
import { createPoll } from '../api.ts';
import { useI18n } from '../i18n.tsx';
import type { Poll } from '../types.ts';
import { getOptionAccent } from '../utils/palette.ts';
import LegalNotice from './LegalNotice.tsx';

interface OptionDraft {
  label: string;
  url: string;
  details: string;
  showExtra: boolean;
}

interface QuestionDraft {
  question: string;
  allowMultiple: boolean;
  required: boolean;
  options: OptionDraft[];
}

type OptionTextField = 'label' | 'url' | 'details';

type FormError =
  | { key: string; params?: Record<string, string | number> }
  | { serverMessage?: string; fallbackKey: string };

interface CreatePollProps {
  onCreated: (poll: Poll) => void;
}

const MAX_QUESTIONS = 10;

function createEmptyOption(): OptionDraft {
  return { label: '', url: '', details: '', showExtra: false };
}

function createEmptyQuestion(required = false): QuestionDraft {
  return {
    question: '',
    allowMultiple: false,
    required,
    options: [createEmptyOption(), createEmptyOption()],
  };
}

export default function CreatePoll({ onCreated }: CreatePollProps) {
  const { t, translateServerError } = useI18n();
  const [pollTitle, setPollTitle] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<QuestionDraft[]>([createEmptyQuestion(true)]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormError | null>(null);

  const isMultiQuestion = questions.length > 1;

  const updateQuestion = (qIdx: number, updater: (q: QuestionDraft) => QuestionDraft) => {
    setQuestions((prev) => prev.map((q, i) => (i === qIdx ? updater(q) : q)));
  };

  const handleOptionFieldChange = (
    qIdx: number,
    optIdx: number,
    field: OptionTextField,
    value: string
  ) => {
    updateQuestion(qIdx, (q) => ({
      ...q,
      options: q.options.map((opt, i) => (i === optIdx ? { ...opt, [field]: value } : opt)),
    }));
  };

  const toggleOptionExtra = (qIdx: number, optIdx: number) => {
    updateQuestion(qIdx, (q) => ({
      ...q,
      options: q.options.map((opt, i) =>
        i === optIdx ? { ...opt, showExtra: !opt.showExtra } : opt
      ),
    }));
  };

  const addOption = (qIdx: number) => {
    updateQuestion(qIdx, (q) =>
      q.options.length >= 12 ? q : { ...q, options: [...q.options, createEmptyOption()] }
    );
  };

  const removeOption = (qIdx: number, optIdx: number) => {
    updateQuestion(qIdx, (q) =>
      q.options.length <= 2 ? q : { ...q, options: q.options.filter((_, i) => i !== optIdx) }
    );
  };

  const addQuestion = () => {
    if (questions.length >= MAX_QUESTIONS) return;
    setQuestions((prev) => [...prev, createEmptyQuestion(false)]);
  };

  const removeQuestion = (qIdx: number) => {
    if (questions.length <= 1) return;
    setQuestions((prev) =>
      prev
        .filter((_, i) => i !== qIdx)
        .map((q, i) => (i === 0 ? { ...q, required: true } : q))
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const cleanedQuestions = [];
    for (let qIdx = 0; qIdx < questions.length; qIdx += 1) {
      const draft = questions[qIdx];
      const trimmedQuestion = draft.question.trim();
      const cleanedOptions = draft.options
        .map((o) => ({
          label: o.label.trim(),
          url: o.url.trim(),
          details: o.details.trim(),
        }))
        .filter((o) => o.label);

      if (!trimmedQuestion) {
        setError(
          isMultiQuestion
            ? { key: 'create.errorQuestionNumberRequired', params: { n: qIdx + 1 } }
            : { key: 'create.errorQuestionRequired' }
        );
        return;
      }
      if (cleanedOptions.length < 2) {
        setError(
          isMultiQuestion
            ? { key: 'create.errorMinOptionsNumber', params: { n: qIdx + 1 } }
            : { key: 'create.errorMinOptions' }
        );
        return;
      }

      cleanedQuestions.push({
        question: trimmedQuestion,
        allowMultiple: draft.allowMultiple,
        required: qIdx === 0 ? true : draft.required,
        options: cleanedOptions,
      });
    }

    const finalTitle = (isMultiQuestion ? pollTitle.trim() : '') || cleanedQuestions[0].question;

    setSubmitting(true);
    try {
      const poll = await createPoll({
        question: finalTitle,
        description: description.trim(),
        questions: cleanedQuestions,
      });
      onCreated(poll);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      setError({ serverMessage: message, fallbackKey: 'create.errorCreateFailed' });
    } finally {
      setSubmitting(false);
    }
  };

  const errorMessage = error
    ? 'key' in error
      ? t(error.key, error.params)
      : translateServerError(error.serverMessage, error.fallbackKey)
    : '';

  const renderQuestionFields = (draft: QuestionDraft, qIdx: number) => (
    <div key={qIdx} className={isMultiQuestion ? 'question-editor-block' : undefined}>
      {isMultiQuestion && (
        <div className="question-editor-header">
          <div className="question-editor-title">
            <span className="question-index">{String(qIdx + 1).padStart(2, '0')}</span>
            <span>{t('create.questionShortLabel')}</span>
          </div>
          <div className="question-editor-controls">
            {qIdx === 0 ? (
              <span className="question-required-pill">{t('create.requiredQuestion')}</span>
            ) : (
              <label className="question-required-toggle">
                <input
                  type="checkbox"
                  checked={draft.required}
                  onChange={(e) =>
                    updateQuestion(qIdx, (q) => ({ ...q, required: e.target.checked }))
                  }
                />
                <span>{t('create.requiredQuestion')}</span>
              </label>
            )}
            <button
              type="button"
              className="btn-icon"
              onClick={() => removeQuestion(qIdx)}
              title={t('create.removeQuestion')}
              aria-label={t('create.removeQuestionAria', { n: qIdx + 1 })}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      <div className="form-group">
        <label className="form-label" htmlFor={`poll-question-${qIdx}`}>
          <span>
            {isMultiQuestion ? t('create.questionShortLabel') : t('create.questionLabel')}
          </span>
          <span className="form-hint">{draft.question.length}/280</span>
        </label>
        <input
          id={`poll-question-${qIdx}`}
          className="input"
          type="text"
          maxLength={280}
          placeholder={t('create.questionPlaceholder')}
          value={draft.question}
          onChange={(e) =>
            updateQuestion(qIdx, (q) => ({ ...q, question: e.target.value }))
          }
          required
        />
      </div>

      {!isMultiQuestion && (
        <div className="form-group">
          <label className="form-label" htmlFor="poll-description">
            <span>{t('create.descriptionLabel')}</span>
            <span className="form-hint">{t('create.optional')}</span>
          </label>
          <textarea
            id="poll-description"
            className="textarea"
            maxLength={500}
            placeholder={t('create.descriptionPlaceholder')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      )}

      <div className="form-group">
        <div className="form-label">
          <span>{t('create.optionsLabel')}</span>
          <span className="form-hint">{draft.options.length}/12</span>
        </div>

        <div className="options-list">
          {draft.options.map((opt, idx) => {
            const hasExtra = Boolean(opt.url.trim() || opt.details.trim());
            const isExtraOpen = opt.showExtra || hasExtra;
            const accentStyle = { '--row-accent': getOptionAccent(idx) } as CSSProperties;
            return (
              <div key={idx} className="option-editor-item" style={accentStyle}>
                <div className="option-input-row">
                  <span className="option-index">{idx + 1}</span>
                  <input
                    className="input"
                    type="text"
                    maxLength={160}
                    placeholder={t('create.optionPlaceholder', { n: idx + 1 })}
                    value={opt.label}
                    onChange={(e) => handleOptionFieldChange(qIdx, idx, 'label', e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        idx === draft.options.length - 1 &&
                        draft.options.length < 12
                      ) {
                        e.preventDefault();
                        addOption(qIdx);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={`btn-info-toggle ${isExtraOpen ? 'active' : ''}`}
                    onClick={() => toggleOptionExtra(qIdx, idx)}
                    title={isExtraOpen ? t('create.hideExtraInfo') : t('create.addExtraInfo')}
                    aria-expanded={isExtraOpen}
                    aria-label={t('create.addExtraInfoAria', { n: idx + 1 })}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                    <span>{t('create.infoButton')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={() => removeOption(qIdx, idx)}
                    disabled={draft.options.length <= 2}
                    title={t('create.removeOption')}
                    aria-label={t('create.removeOptionAria', { n: idx + 1 })}
                  >
                    ✕
                  </button>
                </div>

                {isExtraOpen && (
                  <div className="option-extra-fields">
                    <input
                      className="input input-sm"
                      type="text"
                      inputMode="url"
                      maxLength={500}
                      placeholder={t('create.linkPlaceholder')}
                      value={opt.url}
                      onChange={(e) => handleOptionFieldChange(qIdx, idx, 'url', e.target.value)}
                    />
                    <input
                      className="input input-sm"
                      type="text"
                      maxLength={240}
                      placeholder={t('create.detailsPlaceholder')}
                      value={opt.details}
                      onChange={(e) =>
                        handleOptionFieldChange(qIdx, idx, 'details', e.target.value)
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {draft.options.length < 12 && (
          <div style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => addOption(qIdx)}>
              {t('create.addOption')}
            </button>
          </div>
        )}
      </div>

      <div className="form-group" style={isMultiQuestion ? { marginBottom: 0 } : undefined}>
        <div className="form-label">
          <span>{t('create.votingType')}</span>
        </div>
        <div className="segmented" role="group" aria-label={t('create.votingType')}>
          <button
            type="button"
            className={`segmented-btn ${!draft.allowMultiple ? 'active' : ''}`}
            aria-pressed={!draft.allowMultiple}
            onClick={() => updateQuestion(qIdx, (q) => ({ ...q, allowMultiple: false }))}
          >
            {t('create.singleChoice')}
          </button>
          <button
            type="button"
            className={`segmented-btn ${draft.allowMultiple ? 'active' : ''}`}
            aria-pressed={draft.allowMultiple}
            onClick={() => updateQuestion(qIdx, (q) => ({ ...q, allowMultiple: true }))}
          >
            {t('create.multipleChoice')}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <form className="card" onSubmit={handleSubmit}>
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {isMultiQuestion && (
        <>
          <div className="form-group">
            <label className="form-label" htmlFor="poll-title">
              <span>{t('create.pollTitleLabel')}</span>
              <span className="form-hint">
                {t('create.optional')} · {pollTitle.length}/280
              </span>
            </label>
            <input
              id="poll-title"
              className="input"
              type="text"
              maxLength={280}
              placeholder={questions[0].question.trim() || t('create.pollTitlePlaceholder')}
              value={pollTitle}
              onChange={(e) => setPollTitle(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="poll-description">
              <span>{t('create.descriptionLabel')}</span>
              <span className="form-hint">{t('create.optional')}</span>
            </label>
            <textarea
              id="poll-description"
              className="textarea"
              maxLength={500}
              placeholder={t('create.descriptionPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </>
      )}

      <div className={isMultiQuestion ? 'question-editor-list' : undefined}>
        {questions.map((draft, qIdx) => renderQuestionFields(draft, qIdx))}
      </div>

      <div className="form-footer form-footer-split">
        {questions.length < MAX_QUESTIONS ? (
          <button type="button" className="btn btn-secondary" onClick={addQuestion}>
            {t('create.addQuestion')}
          </button>
        ) : (
          <span />
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? t('create.submitting') : t('create.submit')}
        </button>
      </div>
      <p className="legal-notice legal-hint">{t('legalNotice.noPersonalData')}</p>
      <LegalNotice action="create" />
    </form>
  );
}
