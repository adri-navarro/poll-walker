export interface PollOption {
  id: number;
  questionId: number;
  label: string;
  details: string;
  url: string;
  votes: number;
  percentage: number;
}

export interface PollQuestion {
  id: number;
  question: string;
  allowMultiple: boolean;
  required: boolean;
  totalVotes: number;
  unansweredVotes: number;
  unansweredPercentage: number;
  options: PollOption[];
}

export interface PollVoter {
  // Empty for votes cast before names were required
  name: string;
  optionIds: number[];
  isYou: boolean;
}

export interface Poll {
  id: string;
  question: string;
  description: string;
  allowMultiple: boolean;
  createdAt: string;
  totalVoters: number;
  totalVotes: number;
  hasVoted: boolean;
  votedOptionIds: number[];
  voters: PollVoter[];
  options: PollOption[];
  questions: PollQuestion[];
}

export interface RecentPollSummary {
  id: string;
  question: string;
  allowMultiple: boolean;
  createdAt: string;
  questionCount: number;
  optionCount: number;
  totalVoters: number;
  optionVotes?: number[];
}

export interface CreatePollOptionInput {
  label: string;
  url?: string;
  details?: string;
}

export interface CreatePollQuestionInput {
  question: string;
  allowMultiple: boolean;
  required?: boolean;
  options: CreatePollOptionInput[];
}

export interface CreatePollPayload {
  question?: string;
  description: string;
  options?: CreatePollOptionInput[];
  allowMultiple?: boolean;
  questions?: CreatePollQuestionInput[];
}

export interface PollResultsUpdate {
  question?: string;
  description?: string;
  allowMultiple?: boolean;
  totalVoters: number;
  totalVotes: number;
  voters: PollVoter[];
  options: PollOption[];
  questions: PollQuestion[];
  lastActorName?: string;
}

export type LiveConnectionStatus = 'connecting' | 'connected' | 'reconnecting';
