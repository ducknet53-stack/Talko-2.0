import React, { useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  FileText,
  Loader2,
  PartyPopper,
  UserPen,
} from 'lucide-react';
import { createPollInConversation } from '../lib/talkoAi';
import { supabase } from '../lib/supabase';
import type { ChatSummary, TalkoAiActionPayload } from '../types/talko';

interface TalkoAiActionCardProps {
  action: TalkoAiActionPayload;
  currentUserId: string;
  activeGroupId?: string | null;
  availableGroups?: ChatSummary[];
  onProfileBioApplied?: (newBio: string) => void;
}

/**
 * Interactive confirmation card for Talko AI assistant suggestions.
 * Never mutates profile, sends messages, or creates polls without explicit click.
 */
export const TalkoAiActionCard: React.FC<TalkoAiActionCardProps> = ({
  action,
  currentUserId,
  activeGroupId = null,
  availableGroups = [],
  onProfileBioApplied,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneText, setDoneText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    activeGroupId || availableGroups[0]?.id || ''
  );

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('Panoya kopyalanamadı.');
    }
  };

  const handleApplyBio = async () => {
    if (!action.bio || !supabase || busy) return;
    setBusy(true);
    setError(null);
    const { error: updErr } = await supabase
      .from('profiles')
      .update({ about: action.bio.trim() })
      .eq('id', currentUserId);
    setBusy(false);
    if (updErr) {
      setError('Biyografi güncellenemedi. Lütfen tekrar deneyin.');
      return;
    }
    setConfirming(false);
    setDoneText('Profil biyografiniz güncellendi.');
    onProfileBioApplied?.(action.bio.trim());
  };

  const handlePublishPoll = async () => {
    if (!action.question || !action.options || action.options.length < 2 || busy) {
      return;
    }
    const targetConvId = activeGroupId || selectedGroupId;
    if (!targetConvId) {
      setError('Anket paylaşmak için bir grup seçin.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await createPollInConversation({
      conversationId: targetConvId,
      userId: currentUserId,
      question: action.question,
      options: action.options,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Anket paylaşılamadı.');
      return;
    }
    setConfirming(false);
    setDoneText('Anket gruba gönderildi.');
  };

  if (action.type === 'bio_draft' && action.bio) {
    return (
      <div className="mt-2.5 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0066FF] dark:text-blue-300">
          <UserPen className="w-4 h-4 shrink-0" />
          <span>{action.title || 'Profil Biyografisi Önerisi'}</span>
        </div>
        <p className="text-sm text-gray-800 dark:text-gray-100 bg-white dark:bg-gray-900/80 rounded-lg border border-blue-100 dark:border-blue-900/40 px-3 py-2">
          {action.bio}
        </p>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {doneText ? (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{doneText}</span>
          </p>
        ) : confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-600 dark:text-gray-300 w-full">
              Bu metin mevcut Talko profil biyografinizin yerini alacak. Onaylıyor musunuz?
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplyBio()}
              className="min-h-[38px] px-3 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Evet, Uygula</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="min-h-[38px] px-3 rounded-lg border border-gray-300 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 cursor-pointer"
            >
              Vazgeç
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="min-h-[38px] px-3 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
            >
              Profilime Uygula
            </button>
            <button
              type="button"
              onClick={() => void handleCopy(action.bio!)}
              className="min-h-[38px] px-3 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-medium text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.type === 'message_draft' && action.text) {
    return (
      <div className="mt-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-800/60 p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
          <FileText className="w-4 h-4 text-[#0066FF] dark:text-blue-400 shrink-0" />
          <span>{action.title || 'Mesaj Taslağı'}</span>
        </div>
        <p className="text-sm text-gray-800 dark:text-gray-100 whitespace-pre-wrap bg-white dark:bg-gray-900 rounded-lg border border-gray-100 dark:border-gray-800 px-3 py-2">
          {action.text}
        </p>
        <button
          type="button"
          onClick={() => void handleCopy(action.text!)}
          className="min-h-[38px] px-3 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Kopyalandı' : 'Taslağı Kopyala'}</span>
        </button>
      </div>
    );
  }

  if (action.type === 'poll_draft' && action.question && action.options) {
    const canPickGroup = Boolean(activeGroupId) || availableGroups.length > 0;
    return (
      <div className="mt-2.5 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 p-3 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0066FF] dark:text-blue-300">
          <BarChart3 className="w-4 h-4 shrink-0" />
          <span>Anket Önerisi</span>
        </div>
        <p className="text-sm font-semibold text-gray-900 dark:text-white">
          {action.question}
        </p>
        <ul className="space-y-1 text-xs text-gray-700 dark:text-gray-200">
          {action.options.map((opt, idx) => (
            <li
              key={idx}
              className="rounded-lg bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-700 px-2.5 py-1.5"
            >
              {opt}
            </li>
          ))}
        </ul>
        {!activeGroupId && availableGroups.length > 0 && !doneText && (
          <select
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            aria-label="Anketin paylaşılacağı grup"
            className="w-full h-10 px-3 rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs text-gray-900 dark:text-white"
          >
            {availableGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.displayName}
              </option>
            ))}
          </select>
        )}
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {doneText ? (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{doneText}</span>
          </p>
        ) : !canPickGroup ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Bu anketi paylaşmak için bir grup sohbeti oluşturup oradan @TalkoSpark ile çağırabilirsiniz.
          </p>
        ) : confirming ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePublishPoll()}
              className="min-h-[38px] px-3 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Onayla ve Anketi Paylaş</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="min-h-[38px] px-3 rounded-lg border border-gray-300 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 cursor-pointer"
            >
              Vazgeç
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="min-h-[38px] px-3 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
          >
            Anketi Gruba Paylaş
          </button>
        )}
      </div>
    );
  }

  if (action.type === 'group_activity' && action.title) {
    return (
      <div className="mt-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-800/60 p-3 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0066FF] dark:text-blue-300">
          <PartyPopper className="w-4 h-4 shrink-0" />
          <span>{action.title}</span>
        </div>
        {action.description && (
          <p className="text-xs text-gray-700 dark:text-gray-200 leading-relaxed">
            {action.description}
          </p>
        )}
      </div>
    );
  }

  return null;
};
