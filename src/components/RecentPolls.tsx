import { useI18n } from '../i18n.tsx';
import type { RecentPollSummary } from '../types.ts';
import { getOptionAccent } from '../utils/palette.ts';

interface RecentPollsProps {
  polls: RecentPollSummary[];
  onSelectPoll: (id: string) => void;
}

export default function RecentPolls({ polls, onSelectPoll }: RecentPollsProps) {
  const { t } = useI18n();

  if (!polls || polls.length === 0) return null;

  return (
    <section className="recent-section">
      <div className="section-header">
        <h2 className="section-title">{t('recent.title')}</h2>
      </div>
      <div className="recent-grid">
        {polls.map((poll) => {
          const optionVotes = poll.optionVotes ?? [];
          const totalOptionVotes = optionVotes.reduce((sum, n) => sum + n, 0);

          return (
            <button
              key={poll.id}
              type="button"
              className="recent-card"
              onClick={() => onSelectPoll(poll.id)}
            >
              <div className="recent-card-title">{poll.question}</div>
              <div className="recent-card-bottom">
                <div className="recent-card-meta">
                  <span className="recent-type">
                    {poll.questionCount > 1
                      ? t('poll.questionsCount', { n: poll.questionCount })
                      : poll.allowMultiple
                        ? t('poll.multipleChoice')
                        : t('poll.singleChoice')}
                  </span>
                  <span className="recent-voters">
                    {poll.totalVoters}{' '}
                    {poll.totalVoters === 1 ? t('poll.voterSingular') : t('poll.voterPlural')}
                  </span>
                </div>
                <div className="recent-bar" aria-hidden="true">
                  {totalOptionVotes > 0
                    ? optionVotes.map((votes, idx) => {
                        if (votes <= 0) return null;
                        const pct = (votes / totalOptionVotes) * 100;
                        return (
                          <span
                            key={idx}
                            className="recent-bar-segment"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: getOptionAccent(idx),
                            }}
                          />
                        );
                      })
                    : Array.from({ length: Math.min(poll.optionCount, 6) }).map((_, idx) => (
                        <span
                          key={idx}
                          className="recent-bar-segment is-empty"
                          style={{ flex: 1 }}
                        />
                      ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
