import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  addGroupAiMemory,
  addPersonalAiMemory,
  deleteAiMemory,
  fetchGroupAiMemoryState,
  fetchPersonalAiMemoryState,
  setGroupAiMemoryEnabled,
  setPersonalAiMemoryEnabled,
} from '../lib/talkoAi';
import type { TalkoAiMemoryItem } from '../types/talko';

interface TalkoAiMemoryModalProps {
  open: boolean;
  scope: 'personal' | 'group';
  userId: string;
  conversationId?: string | null;
  groupTitle?: string;
  onClose: () => void;
}

/**
 * Opt-in memory manager. Personal memory is strictly private and never shared
 * with group members; group memory is isolated and OFF by default.
 */
export const TalkoAiMemoryModal: React.FC<TalkoAiMemoryModalProps> = ({
  open,
  scope,
  userId,
  conversationId,
  groupTitle,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [memories, setMemories] = useState<TalkoAiMemoryItem[]>([]);
  const [newNote, setNewNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (scope === 'personal') {
      const res = await fetchPersonalAiMemoryState(userId);
      setEnabled(res.enabled);
      setMemories(res.memories);
      setError(res.error);
    } else if (conversationId) {
      const res = await fetchGroupAiMemoryState(conversationId);
      setEnabled(res.enabled);
      setMemories(res.memories);
      setError(res.error);
    }
    setLoading(false);
  }, [conversationId, scope, userId]);

  useEffect(() => {
    if (open) {
      void loadState();
    }
  }, [loadState, open]);

  if (!open) return null;

  const handleToggle = async () => {
    const next = !enabled;
    setSaving(true);
    setError(null);
    const err =
      scope === 'personal'
        ? await setPersonalAiMemoryEnabled(userId, next)
        : conversationId
          ? await setGroupAiMemoryEnabled({
              conversationId,
              userId,
              enabled: next,
            })
          : 'Grup kimliği bulunamadı.';
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setEnabled(next);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim() || saving) return;
    if (!enabled) {
      setError('Not eklemek için önce hafızayı açın.');
      return;
    }
    setSaving(true);
    setError(null);
    const res =
      scope === 'personal'
        ? await addPersonalAiMemory(userId, newNote)
        : conversationId
          ? await addGroupAiMemory({
              conversationId,
              userId,
              content: newNote,
            })
          : { item: null, error: 'Grup kimliği bulunamadı.' };
    setSaving(false);
    if (res.error || !res.item) {
      setError(res.error || 'Kayıt eklenemedi.');
      return;
    }
    setMemories((prev) => [res.item!, ...prev]);
    setNewNote('');
  };

  const handleDelete = async (id: string) => {
    setError(null);
    const err = await deleteAiMemory(id);
    if (err) {
      setError(err);
      return;
    }
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={scope === 'personal' ? 'Kişisel Talko Spark Hafızası' : 'Grup Talko Spark Hafızası'}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[85dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Brain className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                {scope === 'personal'
                  ? 'Kişisel AI Hafızası'
                  : `${groupTitle || 'Grup'} AI Hafızası`}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                {scope === 'personal'
                  ? 'Yalnızca size özel · Gruplarda paylaşılmaz'
                  : 'Varsayılan kapalı · Yalnızca bu grup için'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto talko-scroll p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 bg-slate-50 dark:bg-gray-800/40">
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {scope === 'personal' ? 'Kişisel hafızayı kullan' : 'Grup hafızasını kullan'}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {enabled
                  ? 'Talko Spark aşağıdaki kayıtlı notları yanıtlarda dikkate alır.'
                  : 'Kapalı. İzinsiz kalıcı hafıza oluşturulmaz.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              disabled={saving || loading}
              onClick={() => void handleToggle()}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                enabled ? 'bg-[#0066FF]' : 'bg-gray-300 dark:bg-gray-600'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
            <ShieldCheck className="w-4 h-4 text-[#0066FF] dark:text-blue-400 shrink-0 mt-0.5" />
            <span>
              {scope === 'personal'
                ? 'Kişisel notlarınız yalnızca birebir Talko Spark sohbetinde kullanılır ve grup üyelerine asla açılmaz.'
                : 'Grup hafızası yalnızca bu grubun üyeleri içindir; kişisel hafızalar buraya aktarılmaz.'}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleAdd(e)} className="flex gap-2">
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              maxLength={400}
              disabled={!enabled || saving}
              placeholder={
                enabled
                  ? 'Hatırlanacak kısa bir bilgi ekleyin...'
                  : 'Önce hafızayı açın...'
              }
              className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF] disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!enabled || !newNote.trim() || saving}
              className="min-w-[44px] h-11 px-3.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Ekle</span>
            </button>
          </form>

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
              <span>Yükleniyor...</span>
            </div>
          ) : memories.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-500 dark:text-gray-400">
              Henüz kayıtlı bir hafıza notu yok.
            </p>
          ) : (
            <ul className="space-y-2">
              {memories.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-800/50 p-3"
                >
                  <p className="text-sm text-gray-800 dark:text-gray-100 break-words flex-1 min-w-0">
                    {item.content}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Hafıza notunu sil"
                    className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
