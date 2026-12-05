import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import {
  fetchPoll,
  submitVote,
  subscribeToPollResults,
  updateVote,
  type ApiError,
} from '../api.ts';
import { useI18n } from '../i18n.tsx';
import type { LiveConnectionStatus, Poll, PollQuestion, PollVoter } from '../types.ts';
import { getInitials, getNameAccent, getOptionAccent } from '../utils/palette.ts';
import ConfettiBurst from './ConfettiBurst.tsx';
import LegalNotice from './LegalNotice.tsx';
import RollingNumber from './RollingNumber.tsx';
import VoterRockets, { type RocketLaunch } from './VoterRockets.tsx';

interface PollViewProps {
  pollId: string;
  justCreated: boolean;
  onCreateNew: () => void;
}

interface PollErrorState {
  serverMessage?: string;
  fallbackKey: string;
}

function formatLinkLabel(url: string, fallbackLabel: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return fallbackLabel;
  }
}

// Name/choice rows of voters, oldest first. The SSE stream never knows which row is the viewer.
function withYouMarker(voters: PollVoter[], youIndex: number): PollVoter[] {
  return voters.map((v, i) => ({ ...v, isYou: i === youIndex }));
}

function getPollQuestions(poll: Poll): PollQuestion[] {
  if (poll.questions && poll.questions.length > 0) return poll.questions;
  return [
    {
      id: 0,
      question: poll.question,
      allowMultiple: poll.allowMultiple,
      required: true,
      totalVotes: poll.totalVotes,
      unansweredVotes: 0,
      unansweredPercentage: 0,
      options: poll.options,
    },
  ];
}

export default function PollView({ pollId, justCreated, onCreateNew }: PollViewProps) {
  const { t, translateServerError } = useI18n();
  const [poll, setPoll] = useState<Poll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<PollErrorState | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveConnectionStatus>('connecting');
  const [livePulse, setLivePulse] = useState(false);
  const [confettiTick, setConfettiTick] = useState(0);
  const [rockets, setRockets] = useState<RocketLaunch[]>([]);
  const [voteNoticeKey, setVoteNoticeKey] = useState('');
  const [voterName, setVoterName] = useState('');
  // Index of the viewer's row in poll.voters (-1: not voted). Voters are append-only, so the
  // index stays valid across SSE updates, which carry isYou=false on every row.
  const youIndexRef = useRef(-1);
  // Rows at or after this index get the entry animation; the initial list does not animate.
  const animateFromRef = useRef(Number.POSITIVE_INFINITY);
  const pulseTimerRef = useRef<number | null>(null);
  const suppressOwnRocketUntilRef = useRef(0);
  const rocketIdRef = useRef(0);
  const rocketTimersRef = useRef<number[]>([]);

  const launchVoterRocket = (name: string) => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = ++rocketIdRef.current;
    const displayName = name || t('poll.anonymous');
    const rocket: RocketLaunch = {
      id,
      name: displayName,
      accent: getNameAccent(displayName),
      leftPct: Math.round(16 + Math.random() * 68),
      tiltDeg: Math.round((Math.random() - 0.5) * 8),
    };
    setRockets((prev) => [...prev, rocket]);
    const timer = window.setTimeout(() => {
      setRockets((prev) => prev.filter((r) => r.id !== id));
      rocketTimersRef.current = rocketTimersRef.current.filter((tId) => tId !== timer);
    }, 3550);
    rocketTimersRef.current.push(timer);
  };

  const applyFullPoll = (data: Poll) => {
    youIndexRef.current = data.voters.findIndex((v) => v.isYou);
    if (animateFromRef.current === Number.POSITIVE_INFINITY) {
      animateFromRef.current = data.voters.length;
    }
    setPoll(data);
  };

  useEffect(() => {
    // Ignore a stale poll from the previous id while the new one loads, otherwise it would
    // overwrite the reset below and the new poll's initial rows would animate.
    if (poll && poll.id !== pollId) return;
    animateFromRef.current = poll ? poll.voters.length : Number.POSITIVE_INFINITY;
  });

  useEffect(() => {
    if (justCreated) {
      setConfettiTick((n) => n + 1);
    }
  }, [justCreated, pollId]);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/poll/${pollId}`;
  }, [pollId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedIds([]);
    setIsEditing(false);
    setVoteNoticeKey('');
    setVoterName('');
    youIndexRef.current = -1;
    animateFromRef.current = Number.POSITIVE_INFINITY;

    fetchPoll(pollId)
      .then((data) => {
        if (!active) return;
        applyFullPoll(data);
        setShowResults(Boolean(data.hasVoted));
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message = err instanceof Error ? err.message : undefined;
        setError({ serverMessage: message, fallbackKey: 'poll.errorLoadFailed' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsubscribe = subscribeToPollResults(
      pollId,
      (update) => {
        if (
          update.lastActorName !== undefined &&
          Date.now() > suppressOwnRocketUntilRef.current
        ) {
          launchVoterRocket(update.lastActorName);
        }
        setPoll((prev) => {
          if (!prev) return prev;
          if (
            update.lastActorName !== undefined ||
            update.totalVoters !== prev.totalVoters ||
            update.totalVotes !== prev.totalVotes
          ) {
            setLivePulse(true);
            if (pulseTimerRef.current !== null) {
              window.clearTimeout(pulseTimerRef.current);
            }
            pulseTimerRef.current = window.setTimeout(() => setLivePulse(false), 500);
          }
          return {
            ...prev,
            question: update.question ?? prev.question,
            description: update.description ?? prev.description,
            allowMultiple: update.allowMultiple ?? prev.allowMultiple,
            totalVoters: update.totalVoters,
            totalVotes: update.totalVotes,
            voters: withYouMarker(update.voters, youIndexRef.current),
            options: update.options,
            questions: update.questions ?? prev.questions,
          };
        });
      },
      (status) => setLiveStatus(status)
    );

    return () => {
      active = false;
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      for (const timer of rocketTimersRef.current) {
        window.clearTimeout(timer);
      }
      rocketTimersRef.current = [];
      setRockets([]);
      unsubscribe();
    };
  }, [pollId]);

  const toggleOption = (question: PollQuestion, optionId: number) => {
    if (question.allowMultiple) {
      setSelectedIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
      );
    } else {
      const questionOptionIds = new Set(question.options.map((o) => o.id));
      setSelectedIds((prev) => {
        if (!question.required && prev.includes(optionId)) {
          return prev.filter((id) => id !== optionId);
        }
        return [...prev.filter((id) => !questionOptionIds.has(id)), optionId];
      });
    }
  };

  // Keyboard shortcuts (1-9) on single-question polls
  const pollQuestions = poll ? getPollQuestions(poll) : [];
  const isMultiQuestion = pollQuestions.length > 1;
  const isVotingFormOpen = Boolean(poll && !showResults && (!poll.hasVoted || isEditing));

  useEffect(() => {
    if (!isVotingFormOpen || !poll || isMultiQuestion) return;
    const onlyQuestion = pollQuestions[0];
    if (!onlyQuestion) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        const opt = onlyQuestion.options[idx];
        if (opt) {
          e.preventDefault();
          toggleOption(onlyQuestion, opt.id);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const handleStartEdit = () => {
    if (!poll) return;
    setSelectedIds(poll.votedOptionIds || []);
    setIsEditing(true);
    setShowResults(false);
    setError(null);
    setVoteNoticeKey('');
  };

  const handleBackToVote = () => {
    setShowResults(false);
    setError(null);
    setVoteNoticeKey('');
  };

  const handleShowResults = () => {
    setIsEditing(false);
    setShowResults(true);
    setError(null);
  };

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const answeredCount = pollQuestions.filter((q) =>
    q.options.some((o) => selectedSet.has(o.id))
  ).length;
  const allRequiredAnswered =
    pollQuestions.length > 0 &&
    pollQuestions.every((q) => !q.required || q.options.some((o) => selectedSet.has(o.id)));

  const handleVote = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!allRequiredAnswered) return;

    const trimmedName = voterName.trim();
    if (!isEditing && !trimmedName) {
      setError({ fallbackKey: 'poll.errorNameRequired' });
      return;
    }

    setSubmitting(true);
    setError(null);
    setVoteNoticeKey('');
    suppressOwnRocketUntilRef.current = Date.now() + 2000;

    try {
      const updated = isEditing
        ? await updateVote(pollId, selectedIds)
        : await submitVote(pollId, selectedIds, trimmedName);
      applyFullPoll(updated);
      const wasNewVote = !isEditing;
      setIsEditing(false);
      setShowResults(true);
      setVoteNoticeKey(wasNewVote ? 'poll.voteSaved' : 'poll.voteUpdated');
      setConfettiTick((n) => n + 1);
    } catch (err: unknown) {
      const apiErr = err as ApiError;
      if (apiErr.alreadyVoted && apiErr.poll) {
        applyFullPoll(apiErr.poll);
        setIsEditing(false);
        setShowResults(true);
        setVoteNoticeKey('poll.alreadyVotedNotice');
      } else {
        setError({
          serverMessage: apiErr instanceof Error ? apiErr.message : undefined,
          fallbackKey: isEditing ? 'poll.errorUpdateVote' : 'poll.errorSubmitVote',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      const temp = document.createElement('textarea');
      temp.value = shareUrl;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share || !poll) return;
    try {
      await navigator.share({
        title: poll.question,
        text: t('poll.shareText', { question: poll.question }),
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const errorMessage = error
    ? translateServerError(error.serverMessage, error.fallbackKey)
    : '';
  const voteNotice = voteNoticeKey ? t(voteNoticeKey) : '';

  if (loading) {
    return (
      <div className="card poll-loading-card">
        <div className="loading-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="poll-loading-text">{t('poll.loading')}</p>
      </div>
    );
  }

  if (!poll) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
        <h2 style={{ marginTop: 0 }}>{t('poll.notFoundTitle')}</h2>
        {errorMessage && (
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>{errorMessage}</p>
        )}
        <button type="button" className="btn btn-primary" onClick={onCreateNew}>
          {t('poll.createNew')}
        </button>
      </div>
    );
  }

  const votedSet = new Set(poll.votedOptionIds || []);
  const optionMeta = new Map<number, { label: string; accent: string }>();
  for (const q of pollQuestions) {
    q.options.forEach((o, idx) => {
      optionMeta.set(o.id, { label: o.label, accent: getOptionAccent(idx) });
    });
  }
  const ownName = poll.voters.find((v) => v.isYou)?.name;
  const shortcutMax = !isMultiQuestion ? Math.min(pollQuestions[0]?.options.length ?? 0, 9) : 0;

  const headerContent = (
    <div className="poll-header">
      <div className="poll-meta">
        <span className={`badge badge-counter ${livePulse ? 'is-pulse' : ''}`}>
          <RollingNumber value={poll.totalVoters} className="badge-counter-num" />
          <span className="badge-counter-label">
            {poll.totalVoters === 1 ? t('poll.voterSingular') : t('poll.voterPlural')}
          </span>
        </span>
        <span className="badge badge-primary">
          {isMultiQuestion
            ? t('poll.questionsCount', { n: pollQuestions.length })
            : poll.allowMultiple
              ? t('poll.multipleChoice')
              : t('poll.singleChoice')}
        </span>
        {liveStatus === 'connected' && (
          <span className="badge badge-live">
            <span className={`live-dot ${livePulse ? 'is-pulse' : ''}`} />{' '}
            {t('poll.liveResults')}
          </span>
        )}
      </div>

      <h1 className="poll-question">{poll.question}</h1>
      {poll.description && <p className="poll-description">{poll.description}</p>}

      <div className="poll-header-share">
        <button
          type="button"
          className={`btn btn-sm btn-secondary ${copied ? 'is-copied' : ''}`}
          onClick={handleCopyLink}
        >
          {copied ? (
            <>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>{t('poll.copied')}</span>
            </>
          ) : (
            <>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              <span>{t('poll.copyLink')}</span>
            </>
          )}
        </button>
        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleNativeShare}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            <span>{t('poll.share')}</span>
          </button>
        )}
      </div>
    </div>
  );

  const alertsContent = (
    <>
      {justCreated && <div className="alert alert-success">{t('poll.justCreated')}</div>}
      {voteNotice && <div className="alert alert-info">{voteNotice}</div>}
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}
    </>
  );

  const bodyContent = isVotingFormOpen ? (
        <form onSubmit={handleVote} className={isMultiQuestion ? 'poll-multi-stack' : undefined}>
          <div className={isMultiQuestion ? 'poll-questions-stack' : undefined}>
            {pollQuestions.map((question, qIdx) => {
              const isQuestionAnswered = question.options.some((o) => selectedSet.has(o.id));
              return (
                <section
                  key={question.id}
                  className={isMultiQuestion ? 'card question-card' : undefined}
                >
                  {isMultiQuestion && (
                    <div className="question-section-header">
                      <span
                        className={`question-index ${isQuestionAnswered ? 'is-answered' : ''}`}
                      >
                        {String(qIdx + 1).padStart(2, '0')}
                      </span>
                      <div className="question-section-copy">
                        <h2 className="question-section-title">{question.question}</h2>
                        <span className="question-type-pill">
                          {question.allowMultiple
                            ? t('poll.multipleChoice')
                            : t('poll.singleChoice')}
                        </span>
                        <span
                          className={`question-type-pill ${
                            question.required ? 'is-required' : 'is-optional'
                          }`}
                        >
                          {question.required ? t('poll.required') : t('poll.optional')}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="vote-options">
                    {question.options.map((option, idx) => {
                      const checked = selectedSet.has(option.id);
                      const accent = getOptionAccent(idx);
                      const rowStyle = { '--row-accent': accent } as CSSProperties;
                      return (
                        <label
                          key={option.id}
                          className={`vote-option-card ${checked ? 'selected' : ''}`}
                          style={rowStyle}
                        >
                          <input
                            className="sr-only-input"
                            type={question.allowMultiple ? 'checkbox' : 'radio'}
                            name={`poll-option-${question.id}`}
                            checked={checked}
                            onChange={() => toggleOption(question, option.id)}
                            onClick={() => {
                              if (!question.allowMultiple && !question.required && checked) {
                                toggleOption(question, option.id);
                              }
                            }}
                          />
                          <span
                            className={`option-control ${
                              question.allowMultiple ? 'is-checkbox' : 'is-radio'
                            } ${checked ? 'is-checked' : ''}`}
                            aria-hidden="true"
                          >
                            {checked &&
                              (question.allowMultiple ? (
                                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                                  <path
                                    d="M3.2 8.4L6.4 11.5L12.8 4.8"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              ) : (
                                <span className="option-control-dot" />
                              ))}
                          </span>

                          <div className="vote-option-content">
                            <span className="vote-option-label">{option.label}</span>
                            {option.details && (
                              <span className="vote-option-details">{option.details}</span>
                            )}
                            {option.url && (
                              <a
                                href={option.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="option-link"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <svg
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                  <polyline points="15 3 21 3 21 9" />
                                  <line x1="10" y1="14" x2="21" y2="3" />
                                </svg>
                                <span>{formatLinkLabel(option.url, t('poll.moreInfo'))}</span>
                              </a>
                            )}
                          </div>

                          {!isMultiQuestion && idx < 9 && (
                            <kbd className="option-kbd" aria-hidden="true">
                              {idx + 1}
                            </kbd>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {shortcutMax >= 2 && (
            <p className="shortcut-hint" aria-hidden="true">
              {t('poll.shortcutHint', { n: shortcutMax })}
            </p>
          )}

          <div className={isMultiQuestion ? 'card poll-submit-card' : undefined}>
            <div className="form-group voter-name">
              {isEditing ? (
                ownName && <p className="voting-as">{t('poll.votingAs', { name: ownName })}</p>
              ) : (
                <>
                  <label className="form-label" htmlFor="voter-name-input">
                    {t('poll.nameLabel')}
                  </label>
                  <input
                    id="voter-name-input"
                    className="input"
                    type="text"
                    value={voterName}
                    onChange={(e) => setVoterName(e.target.value)}
                    maxLength={40}
                    required
                    autoComplete="nickname"
                    placeholder={t('poll.namePlaceholder')}
                    aria-describedby="voter-name-help"
                  />
                  <p id="voter-name-help" className="form-hint voter-name-help">
                    {t('poll.nameHelp')}
                  </p>
                </>
              )}
            </div>

            <div className="poll-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleShowResults}
              >
                {isEditing ? t('poll.cancel') : t('poll.showResults')}
              </button>
              <div className="poll-submit-group">
                {isMultiQuestion && (
                  <span className="answered-progress">
                    {t('poll.answeredProgress', {
                      answered: answeredCount,
                      total: pollQuestions.length,
                    })}
                  </span>
                )}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!allRequiredAnswered || submitting}
                >
                  {submitting
                    ? isEditing
                      ? t('poll.updatingVote')
                      : t('poll.savingVote')
                    : isEditing
                      ? t('poll.updateVote')
                      : t('poll.submitVote')}
                </button>
              </div>
            </div>
            <LegalNotice action="vote" />
          </div>
        </form>
      ) : (
        <div className={isMultiQuestion ? 'poll-multi-stack' : undefined}>
          {poll.totalVoters > 0 && (
            <section
              className={`results-summary ${isMultiQuestion ? 'card results-summary-card' : ''}`}
              aria-labelledby="results-summary-title"
            >
              <div className="results-summary-header">
                <svg
                  className="results-summary-icon"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M5 18h14l1-10-4.5 3.5L12 5 8.5 11.5 4 8l1 10z" />
                </svg>
                <h2 id="results-summary-title" className="results-summary-title">
                  {t('poll.summaryTitle')}
                </h2>
              </div>
              <div className="results-summary-list">
                {pollQuestions.map((question, qIdx) => {
                  const qMaxVotes = Math.max(0, ...question.options.map((o) => o.votes));
                  const leaders =
                    qMaxVotes > 0
                      ? question.options
                          .map((option, optIdx) => ({ option, accent: getOptionAccent(optIdx) }))
                          .filter(({ option }) => option.votes === qMaxVotes)
                      : [];
                  const showNoAnswerLeader =
                    leaders.length === 0 && question.unansweredVotes > 0;
                  if (leaders.length === 0 && !showNoAnswerLeader) return null;
                  const primaryAccent = showNoAnswerLeader ? '#64748b' : leaders[0].accent;
                  const topPct = showNoAnswerLeader
                    ? question.unansweredPercentage
                    : leaders[0].option.percentage;
                  const topVotes = showNoAnswerLeader
                    ? question.unansweredVotes
                    : leaders[0].option.votes;

                  return (
                    <div
                      key={question.id}
                      className="summary-row"
                      style={{ '--row-accent': primaryAccent } as CSSProperties}
                    >
                      <div className="summary-row-left">
                        {isMultiQuestion && (
                          <div className="summary-question-row">
                            <span className="summary-q-index">
                              {String(qIdx + 1).padStart(2, '0')}
                            </span>
                            <span className="summary-q-text">{question.question}</span>
                          </div>
                        )}
                        <div className="summary-winners">
                          {showNoAnswerLeader ? (
                            <span
                              className="summary-winner-chip is-unanswered"
                              style={{ '--chip-accent': '#64748b' } as CSSProperties}
                            >
                              <span className="summary-winner-dot" aria-hidden="true" />
                              <span>{t('poll.noAnswer')}</span>
                            </span>
                          ) : (
                            leaders.map(({ option, accent }) => (
                              <span
                                key={option.id}
                                className="summary-winner-chip"
                                style={{ '--chip-accent': accent } as CSSProperties}
                              >
                                <span className="summary-winner-dot" aria-hidden="true" />
                                <span>{option.label}</span>
                              </span>
                            ))
                          )}
                          {leaders.length > 1 && (
                            <span className="summary-tie-tag">{t('poll.tied')}</span>
                          )}
                        </div>
                      </div>
                      <div className="summary-row-stats">
                        <span className="summary-percent">{topPct}%</span>
                        <span className="summary-votes">
                          {topVotes}{' '}
                          {topVotes === 1 ? t('poll.voteSingular') : t('poll.votePlural')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className={isMultiQuestion ? 'poll-questions-stack' : undefined}>
            {pollQuestions.map((question, qIdx) => {
              const qMaxVotes = Math.max(0, ...question.options.map((o) => o.votes));
              return (
                <section
                  key={question.id}
                  className={isMultiQuestion ? 'card question-card' : undefined}
                >
                  {isMultiQuestion && (
                    <div className="question-section-header">
                      <span className="question-index is-answered">
                        {String(qIdx + 1).padStart(2, '0')}
                      </span>
                      <div className="question-section-copy">
                        <h2 className="question-section-title">{question.question}</h2>
                        <span className="question-type-pill">
                          {question.allowMultiple
                            ? t('poll.multipleChoice')
                            : t('poll.singleChoice')}
                        </span>
                        <span
                          className={`question-type-pill ${
                            question.required ? 'is-required' : 'is-optional'
                          }`}
                        >
                          {question.required ? t('poll.required') : t('poll.optional')}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="results-list">
                    {question.options.map((option, idx) => {
                      const isVoted = votedSet.has(option.id);
                      const isLeader = qMaxVotes > 0 && option.votes === qMaxVotes;
                      const accent = getOptionAccent(idx);
                      const pct = Math.min(100, Math.max(0, option.percentage));
                      const rowStyle = {
                        '--row-accent': accent,
                        '--row-pct': `${pct}%`,
                      } as CSSProperties;

                      return (
                        <div
                          key={option.id}
                          style={rowStyle}
                          className={`result-item ${isVoted ? 'is-voted' : ''} ${
                            isLeader ? 'is-leader' : ''
                          }`}
                        >
                          <div className="result-bg-fill" aria-hidden="true" />
                          <div className="result-content">
                            <div className="result-row-top">
                              <div className="result-label-group">
                                <div className="result-label">
                                  <span className="result-swatch" aria-hidden="true" />
                                  <span>{option.label}</span>
                                  {isVoted && (
                                    <span className="your-vote-tag">{t('poll.yourVote')}</span>
                                  )}
                                  {isLeader && poll.totalVoters > 0 && (
                                    <span className="leader-tag">
                                      <svg
                                        width="11"
                                        height="11"
                                        viewBox="0 0 24 24"
                                        fill="currentColor"
                                        aria-hidden="true"
                                      >
                                        <path d="M5 18h14l1-10-4.5 3.5L12 5 8.5 11.5 4 8l1 10z" />
                                      </svg>
                                      <span>{t('poll.leading')}</span>
                                    </span>
                                  )}
                                </div>
                                {(option.details || option.url) && (
                                  <div className="result-meta">
                                    {option.details && (
                                      <span className="result-details">{option.details}</span>
                                    )}
                                    {option.url && (
                                      <a
                                        href={option.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="option-link"
                                      >
                                        <svg
                                          width="13"
                                          height="13"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2.2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          aria-hidden="true"
                                        >
                                          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                          <polyline points="15 3 21 3 21 9" />
                                          <line x1="10" y1="14" x2="21" y2="3" />
                                        </svg>
                                        <span>
                                          {formatLinkLabel(option.url, t('poll.moreInfo'))}
                                        </span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="result-stats">
                                <span className="result-percent">{option.percentage}%</span>
                                <span className="result-votes">
                                  {option.votes}{' '}
                                  {option.votes === 1
                                    ? t('poll.voteSingular')
                                    : t('poll.votePlural')}
                                </span>
                              </div>
                            </div>

                            <div className="progress-track">
                              <div
                                className={`progress-fill ${pct === 0 ? 'is-empty' : ''}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {question.unansweredVotes > 0 && (
                      <div
                        className="result-item is-unanswered"
                        style={
                          {
                            '--row-accent': '#64748b',
                            '--row-pct': `${Math.min(100, Math.max(0, question.unansweredPercentage))}%`,
                          } as CSSProperties
                        }
                      >
                        <div className="result-bg-fill" aria-hidden="true" />
                        <div className="result-content">
                          <div className="result-row-top">
                            <div className="result-label-group">
                              <div className="result-label">
                                <span className="result-swatch" aria-hidden="true" />
                                <span>{t('poll.noAnswer')}</span>
                              </div>
                            </div>
                            <div className="result-stats">
                              <span className="result-percent">
                                {question.unansweredPercentage}%
                              </span>
                              <span className="result-votes">
                                {question.unansweredVotes}{' '}
                                {question.unansweredVotes === 1
                                  ? t('poll.voteSingular')
                                  : t('poll.votePlural')}
                              </span>
                            </div>
                          </div>
                          <div className="progress-track">
                            <div
                              className="progress-fill"
                              style={{
                                width: `${Math.min(100, Math.max(0, question.unansweredPercentage))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <div className={isMultiQuestion ? 'card poll-footer-card' : undefined}>
            {poll.voters.length > 0 && (
              <section className="voters" aria-labelledby="voters-title">
                <div className="voters-header">
                  <h2 id="voters-title" className="voters-title">
                    {t('poll.votersTitle')}
                  </h2>
                  <span className="voters-count">{poll.voters.length}</span>
                </div>
                <ul className="voters-list">
                  {poll.voters.map((voter, index) => {
                    const displayName = voter.name || t('poll.anonymous');
                    const avatarStyle = {
                      '--avatar-accent': getNameAccent(displayName),
                    } as CSSProperties;

                    return (
                      <li
                        key={index}
                        className={`voter-row ${index >= animateFromRef.current ? 'voter-row-enter' : ''}`}
                      >
                        <div className="voter-identity">
                          <span className="voter-avatar" style={avatarStyle} aria-hidden="true">
                            {getInitials(displayName)}
                          </span>
                          <span className="voter-name-text">
                            {displayName}
                            {voter.isYou && <span className="voter-you"> ({t('poll.you')})</span>}
                          </span>
                        </div>
                        <div className="voter-choices">
                          {voter.optionIds.map((id) => {
                            const meta = optionMeta.get(id);
                            if (!meta) return null;
                            return (
                              <span
                                key={id}
                                className="voter-choice-chip"
                                style={{ '--chip-accent': meta.accent } as CSSProperties}
                              >
                                <span className="voter-choice-dot" aria-hidden="true" />
                                <span>{meta.label}</span>
                              </span>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <div className="poll-actions">
              {!poll.hasVoted ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleBackToVote}
                >
                  {t('poll.backToVote')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleStartEdit}
                >
                  {t('poll.editVote')}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onCreateNew}>
                {t('poll.createOwnPoll')}
              </button>
            </div>
          </div>
        </div>
      );

  if (isMultiQuestion) {
    return (
      <div className="poll-multi-layout">
        <ConfettiBurst trigger={confettiTick} />
        <VoterRockets rockets={rockets} />

        <div className="card poll-card poll-header-card">
          <div className="poll-card-accent" aria-hidden="true" />
          {headerContent}
        </div>

        {alertsContent}
        {bodyContent}
      </div>
    );
  }

  return (
    <div className="card poll-card">
      <div className="poll-card-accent" aria-hidden="true" />
      <ConfettiBurst trigger={confettiTick} />
      <VoterRockets rockets={rockets} />

      {headerContent}
      {alertsContent}
      {bodyContent}
    </div>
  );
}
