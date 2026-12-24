import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Check, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PollData {
  id: string;
  question: string;
  options: string[];
}

interface PollVoteRow {
  user_id: string;
  option_index: number;
}

interface TalkoAiPollCardProps {
  pollId: string;
  currentUserId?: string;
}

/**
 * Live interactive poll bubble backed by talko_ai_polls and talko_ai_poll_votes.
 */
export const TalkoAiPollCard: React.FC<TalkoAiPollCardProps> = ({
  pollId,
  currentUserId,
}) => {
  const [poll, setPoll] = useState<PollData | null>(null);
  const [votes, setVotes] = useState<PollVoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [votingIndex, setVotingIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPoll = useCallback(async () => {
    if (!supabase) return;
    const [pollRes, voteRes] = await Promise.all([
      supabase
        .from('talko_ai_polls')
        .select('id, question, options')
        .eq('id', pollId)
        .maybeSingle(),
      supabase
        .from('talko_ai_poll_votes')
        .select('user_id, option_index')
        .eq('poll_id', pollId),
    ]);

    if (pollRes.data) {
      const opts = Array.isArray(pollRes.data.options)
        ? pollRes.data.options.map((o) => String(o))
        : [];
      setPoll({
        id: pollRes.data.id,
        question: pollRes.data.question,
        options: opts,
      });
    }
    if (voteRes.data) {
      setVotes(voteRes.data as PollVoteRow[]);
    }
    setLoading(false);
  }, [pollId]);

  useEffect(() => {
    void loadPoll();
    if (!supabase) return;

    const channel = supabase
      .channel(`talko-poll-${pollId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'talko_ai_poll_votes',
          filter: `poll_id=eq.${pollId}`,
        },
        () => {
          void loadPoll();
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [loadPoll, pollId]);

  const handleVote = async (optionIndex: number) => {
    if (!supabase || !currentUserId || votingIndex !== null) return;
    setVotingIndex(optionIndex);
    setError(null);
    const { error: voteErr } = await supabase.from('talko_ai_poll_votes').upsert(
      {
        poll_id: pollId,
        user_id: currentUserId,
        option_index: optionIndex,
      },
      { onConflict: 'poll_id,user_id' }
    );
    setVotingIndex(null);
    if (voteErr) {
      setError('Oy kaydedilemedi.');
      return;
    }
    await loadPoll();
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-2 text-xs opacity-80">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>Anket yükleniyor...</span>
      </div>
    );
  }

  if (!poll) {
    return <p className="text-xs opacity-80">Anket bulunamadı.</p>;
  }

  const totalVotes = votes.length;
  const myVote = currentUserId
    ? votes.find((v) => v.user_id === currentUserId)?.option_index ?? null
    : null;

  return (
    <div className="min-w-[230px] max-w-[320px] space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold opacity-90">
        <BarChart3 className="w-4 h-4 shrink-0" />
        <span>Anket · {totalVotes} oy</span>
      </div>
      <p className="text-sm font-semibold leading-snug">{poll.question}</p>
      <div className="space-y-1.5">
        {poll.options.map((opt, idx) => {
          const count = votes.filter((v) => v.option_index === idx).length;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isMine = myVote === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={votingIndex !== null}
              onClick={() => void handleVote(idx)}
              className={`relative w-full text-left rounded-xl overflow-hidden border transition-colors min-h-[40px] px-3 py-2 cursor-pointer ${
                isMine
                  ? 'border-[#0066FF] bg-blue-50/90 dark:bg-blue-950/50 text-gray-900 dark:text-white'
                  : 'border-gray-200 dark:border-slate-700 bg-white/90 dark:bg-slate-800/80 text-gray-900 dark:text-slate-100 hover:bg-gray-50 dark:hover:bg-slate-800'
              }`}
            >
              <div
                className="absolute inset-y-0 left-0 bg-[#0066FF]/15 dark:bg-blue-500/25 transition-all"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
              <div className="relative flex items-center justify-between gap-2 text-xs font-medium">
                <span className="flex items-center gap-1.5 min-w-0">
                  {isMine && <Check className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />}
                  <span className="truncate">{opt}</span>
                </span>
                <span className="tabular-nums shrink-0 opacity-80">
                  {pct}% ({count})
                </span>
              </div>
            </button>
          );
        })}
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
};
