import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Brain,
  Clock,
  ImagePlus,
  Loader2,
  RotateCcw,
  SendHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { ALLOWED_IMAGE_ACCEPT, validateImageFile } from '../lib/media';
import { formatMessageTime } from '../lib/messages';
import {
  clearTalkoAiDmHistory,
  fetchTalkoAiDmMessages,
  fileToBase64DataUrl,
  streamTalkoAiDmMessage,
  type TalkoAiDmLatestSummary,
} from '../lib/talkoAi';
import type {
  ChatSummary,
  TalkoAiActionPayload,
  TalkoAiDmMessage,
} from '../types/talko';
import { TalkoAiActionCard } from './TalkoAiActionCard';
import { TalkoAiAvatar } from './TalkoAiAvatar';
import { TalkoAiMemoryModal } from './TalkoAiMemoryModal';
import { TalkoMarkdown } from './TalkoMarkdown';

interface TalkoAiWorkspaceProps {
  userId: string;
  availableGroups: ChatSummary[];
  onBackMobile: () => void;
  onProfileBioApplied?: (newBio: string) => void;
  onLatestMessageChange?: (latest: TalkoAiDmLatestSummary | null) => void;
}

const STARTER_PROMPTS = [
  'Bana kısa ve samimi bir Talko profil biyografisi hazırla.',
  'Grup için eğlenceli bir akşam etkinliği ve anket öner.',
  'TypeScript ile temiz bir debounce fonksiyonu yaz ve açıkla.',
  'Yüklediğim fotoğraf hakkında bana neler söyleyebilirsin?',
];

interface UiTalkoAiDmMessage extends TalkoAiDmMessage {
  clientStatus?: 'sending' | 'sent' | 'failed';
  localImagePreviewUrl?: string | null;
  imageUploading?: boolean;
  sendError?: string | null;
  retryPayload?: {
    text: string;
    imageFile?: File | null;
    imagePreviewUrl?: string | null;
    imageBase64?: string | null;
    imageMime?: string | null;
  };
}

export const TalkoAiWorkspace: React.FC<TalkoAiWorkspaceProps> = ({
  userId,
  availableGroups,
  onBackMobile,
  onProfileBioApplied,
  onLatestMessageChange,
}) => {
  const [messages, setMessages] = useState<UiTalkoAiDmMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [streamPhase, setStreamPhase] = useState<'idle' | 'preparing' | 'streaming'>('idle');
  const [streamingText, setStreamingText] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const ownedObjectUrlsRef = useRef<Set<string>>(new Set());

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await fetchTalkoAiDmMessages(userId);
    setMessages(res.messages);
    if (!res.error) {
      const last = res.messages[res.messages.length - 1];
      onLatestMessageChange?.(
        last
          ? { role: last.role, body: last.body, createdAt: last.created_at }
          : null
      );
    }
    setLoadError(res.error);
    setLoading(false);
  }, [onLatestMessageChange, userId]);

  useEffect(() => {
    void loadHistory();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadHistory]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingText, streamPhase]);

  useEffect(() => {
    return () => {
      for (const url of ownedObjectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      ownedObjectUrlsRef.current.clear();
    };
  }, []);

  const clearImage = (revoke = true) => {
    if (pendingImage?.previewUrl && revoke) {
      URL.revokeObjectURL(pendingImage.previewUrl);
      ownedObjectUrlsRef.current.delete(pendingImage.previewUrl);
    }
    setPendingImage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validation = validateImageFile(file);
    if (!validation.valid) {
      setComposerError(validation.error || 'Geçersiz görsel dosyası.');
      return;
    }
    clearImage(true);
    setComposerError(null);
    const previewUrl = URL.createObjectURL(file);
    ownedObjectUrlsRef.current.add(previewUrl);
    setPendingImage({
      file,
      previewUrl,
    });
  };

  const handleDismissFailedMessage = (messageId: string) => {
    setMessages((prev) => {
      const target = prev.find((m) => m.id === messageId);
      if (target?.localImagePreviewUrl) {
        URL.revokeObjectURL(target.localImagePreviewUrl);
        ownedObjectUrlsRef.current.delete(target.localImagePreviewUrl);
      }
      return prev.filter((m) => m.id !== messageId);
    });
  };

  const executeSend = async (params: {
    text: string;
    imageFile?: File | null;
    imagePreviewUrl?: string | null;
    imageBase64?: string | null;
    imageMime?: string | null;
    retryMessageId?: string | null;
  }) => {
    if (streamPhase !== 'idle') return;
    const trimmed = params.text.trim();
    if (!trimmed && !params.imageBase64 && !params.imageFile) return;

    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const tempId = `temp-${idempotencyKey}`;
    const nowIso = new Date().toISOString();
    const hasImage = Boolean(params.imageFile || params.imageBase64);

    const optimisticUserMsg: UiTalkoAiDmMessage = {
      id: tempId,
      user_id: userId,
      role: 'user',
      body: trimmed,
      created_at: nowIso,
      clientStatus: 'sending',
      localImagePreviewUrl: params.imagePreviewUrl ?? null,
      imageUploading: hasImage,
      sendError: null,
      retryPayload: {
        text: trimmed,
        imageFile: params.imageFile ?? null,
        imagePreviewUrl: params.imagePreviewUrl ?? null,
        imageBase64: params.imageBase64 ?? null,
        imageMime: params.imageMime ?? params.imageFile?.type ?? null,
      },
    };

    // Insert optimistic user message AND preparing Spark bubble in the same update
    // so the Spark bubble always appears strictly below the user's message.
    setComposerError(null);
    setMessages((prev) => {
      if (params.retryMessageId) {
        const idx = prev.findIndex((m) => m.id === params.retryMessageId);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = optimisticUserMsg;
          return copy;
        }
      }
      return [...prev, optimisticUserMsg];
    });
    onLatestMessageChange?.({
      role: 'user',
      body: trimmed || 'Görsel',
      createdAt: nowIso,
    });
    setStreamingText('');
    setStreamPhase('preparing');

    let resolvedImageBase64 = params.imageBase64 ?? null;
    let resolvedImageMime = params.imageMime ?? params.imageFile?.type ?? null;
    if (!resolvedImageBase64 && params.imageFile) {
      try {
        resolvedImageBase64 = await fileToBase64DataUrl(params.imageFile);
        resolvedImageMime = params.imageFile.type;
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempId
              ? {
                  ...m,
                  clientStatus: 'failed',
                  imageUploading: false,
                  sendError: 'Görsel okunamadı.',
                }
              : m
          )
        );
        setStreamingText('');
        setStreamPhase('idle');
        return;
      }
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    let reconciledUserMsgId: string | null = null;

    await streamTalkoAiDmMessage({
      idempotencyKey,
      message: trimmed,
      imageBase64: resolvedImageBase64,
      imageMime: resolvedImageMime,
      signal: controller.signal,
      onPreparing: ({ userMessage }) => {
        if (userMessage) {
          reconciledUserMsgId = userMessage.id;
        }
        setMessages((prev) => {
          const withoutDup = userMessage
            ? prev.filter((m) => m.id !== userMessage.id)
            : prev;
          const idx = withoutDup.findIndex((m) => m.id === tempId);
          if (!userMessage) {
            if (idx === -1) return prev;
            const copy = [...withoutDup];
            copy[idx] = {
              ...copy[idx],
              imageUploading: false,
              clientStatus: 'sent',
            };
            return copy;
          }
          const merged: UiTalkoAiDmMessage = {
            ...userMessage,
            localImagePreviewUrl:
              (idx !== -1 ? withoutDup[idx].localImagePreviewUrl : null) ??
              params.imagePreviewUrl ??
              null,
            imageUploading: false,
            clientStatus: 'sent',
            sendError: null,
          };
          if (idx !== -1) {
            const copy = [...withoutDup];
            copy[idx] = merged;
            return copy;
          }
          return [...withoutDup, merged];
        });
        if (userMessage) {
          onLatestMessageChange?.({
            role: userMessage.role,
            body: userMessage.body,
            createdAt: userMessage.created_at,
          });
        }
      },
      onDelta: (delta) => {
        accumulated += delta;
        if (hasImage) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId && m.imageUploading
                ? { ...m, imageUploading: false, clientStatus: 'sent' }
                : m
            )
          );
        }
        setStreamPhase('streaming');
        setStreamingText(accumulated);
      },
      onCompleted: ({ message, action }) => {
        const finalMsg: UiTalkoAiDmMessage = action
          ? { ...message, ai_metadata: { action } }
          : message;
        setMessages((prev) => {
          const updated = prev.map((m) =>
            m.id === tempId || (reconciledUserMsgId && m.id === reconciledUserMsgId)
              ? { ...m, imageUploading: false, clientStatus: 'sent' as const }
              : m
          );
          return updated.some((m) => m.id === finalMsg.id)
            ? updated
            : [...updated, finalMsg];
        });
        onLatestMessageChange?.({
          role: finalMsg.role,
          body: finalMsg.body,
          createdAt: finalMsg.created_at,
        });
        setStreamingText('');
        setStreamPhase('idle');
      },
      onError: (errText) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempId || (reconciledUserMsgId && m.id === reconciledUserMsgId)
              ? {
                  ...m,
                  clientStatus: 'failed',
                  imageUploading: false,
                  sendError: errText,
                  retryPayload: {
                    text: trimmed,
                    imageFile: params.imageFile ?? null,
                    imagePreviewUrl:
                      m.localImagePreviewUrl ?? params.imagePreviewUrl ?? null,
                    imageBase64: resolvedImageBase64,
                    imageMime: resolvedImageMime,
                  },
                }
              : m
          )
        );
        setStreamingText('');
        setStreamPhase('idle');
      },
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (streamPhase !== 'idle') return;
    const text = draft.trim();
    if (!text && !pendingImage) return;

    const imageFile = pendingImage?.file ?? null;
    const imagePreviewUrl = pendingImage?.previewUrl ?? null;

    setDraft('');
    clearImage(false);
    await executeSend({
      text,
      imageFile,
      imagePreviewUrl,
      imageMime: imageFile?.type ?? null,
    });
  };

  const handleClearChat = async () => {
    setClearing(true);
    const res = await clearTalkoAiDmHistory(userId);
    setClearing(false);
    setConfirmClear(false);
    if (!res.ok) {
      setComposerError(res.error || 'Sohbet temizlenemedi.');
      return;
    }
    for (const url of ownedObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    ownedObjectUrlsRef.current.clear();
    setMessages([]);
    onLatestMessageChange?.(null);
  };

  return (
    <section
      aria-label="Talko Spark Sohbeti"
      className="flex flex-col h-full min-h-0 min-w-0 max-w-full overflow-x-hidden bg-slate-50 dark:bg-gray-950"
    >
      {/* Header */}
      <header className="h-14 shrink-0 px-3 sm:px-4 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Sohbet listesine dön"
            className="md:hidden min-w-[44px] min-h-[44px] -ml-2 rounded-full flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <TalkoAiAvatar size="md" />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
              Talko Spark
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
              Resmî Asistan
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMemoryOpen(true)}
            aria-label="Kişisel AI Hafızası"
            title="Kişisel Hafıza"
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
          >
            <Brain className="w-4 h-4 text-[#0066FF] dark:text-blue-400" />
            <span className="hidden sm:inline">Hafıza</span>
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              aria-label="Talko Spark sohbetini temizle"
              title="Geçmişi temizle"
              className="min-w-[44px] min-h-[44px] rounded-xl text-gray-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Message Feed */}
      <div className="flex-1 min-h-0 min-w-0 max-w-full overflow-y-auto overflow-x-hidden talko-scroll px-3 sm:px-6 py-4">
        <div className="w-full min-w-0 max-w-3xl mx-auto space-y-3">
          {confirmClear && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-red-700 dark:text-red-300">
                Talko Spark özel sohbet geçmişiniz silinsin mi?
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleClearChat()}
                  className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  Evet, Sil
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[36px] px-3 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 cursor-pointer"
                >
                  Vazgeç
                </button>
              </div>
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-gray-500">
              <Loader2 className="w-5 h-5 animate-spin text-[#0066FF]" />
              <span className="text-xs">Talko Spark hazırlanıyor...</span>
            </div>
          ) : messages.length === 0 && streamPhase === 'idle' ? (
            <div className="py-10 sm:py-14 flex flex-col items-center text-center space-y-4">
              <TalkoAiAvatar size="xl" />
              <div className="space-y-1 max-w-md">
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Merhaba, ben Talko Spark
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Doğal sohbet edebilir, fotoğraf inceletebilir, kod veya metin yazdırabilir,
                  profil biyografisi ve grup anketi taslakları oluşturabilirsin.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl pt-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void executeSend({ text: prompt })}
                    className="min-h-[44px] text-left rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-blue-50 dark:hover:bg-blue-950/30 hover:border-blue-200 dark:hover:border-blue-900/60 px-3.5 py-2.5 text-xs font-medium text-gray-700 dark:text-gray-200 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isFailed = isUser && msg.clientStatus === 'failed';
            const isSending = isUser && msg.clientStatus === 'sending';
            const hasLocalImage = isUser && Boolean(msg.localImagePreviewUrl);
            const hasText = Boolean(msg.body?.trim());
            const action = msg.ai_metadata?.action as TalkoAiActionPayload | null | undefined;
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 min-w-0 max-w-full ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && <TalkoAiAvatar size="xs" className="mb-0.5 shrink-0" />}
                <div
                  className={`flex flex-col min-w-0 max-w-[88%] sm:max-w-[78%] ${
                    isUser ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`min-w-0 max-w-full overflow-x-hidden [overflow-wrap:anywhere] rounded-[22px] shadow-2xs ${
                      hasLocalImage ? 'p-1.5' : 'px-3.5 py-2.5'
                    } ${
                      isUser
                        ? isFailed
                          ? 'rounded-br-[6px] bg-red-600 dark:bg-red-700 text-white border border-red-400/50 dark:border-red-500/50'
                          : 'rounded-br-[6px] bg-[#0066FF] text-white'
                        : 'rounded-bl-[6px] bg-white dark:bg-[#132033] border border-gray-200/80 dark:border-slate-800 text-gray-900 dark:text-slate-100'
                    }`}
                  >
                    {isUser ? (
                      <>
                        {hasLocalImage && msg.localImagePreviewUrl && (
                          <div className="relative overflow-hidden rounded-[16px] max-w-[292px]">
                            <img
                              src={msg.localImagePreviewUrl}
                              alt={msg.body?.trim() || 'Gönderilen görsel'}
                              className="block w-auto h-auto max-w-full max-h-[280px] object-cover rounded-[16px]"
                            />
                            {msg.imageUploading && (
                              <div
                                aria-live="polite"
                                className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-white"
                              >
                                <Loader2 className="w-5 h-5 animate-spin" />
                                <span className="text-[11px] font-medium">
                                  Yükleniyor...
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                        {hasText && (
                          <p
                            className={`text-[14.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                              hasLocalImage ? 'px-2 pt-2' : ''
                            }`}
                          >
                            {msg.body}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <TalkoMarkdown content={msg.body} tone="incoming" />
                        {action && (
                          <TalkoAiActionCard
                            action={action}
                            currentUserId={userId}
                            availableGroups={availableGroups}
                            onProfileBioApplied={onProfileBioApplied}
                          />
                        )}
                      </>
                    )}
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums ${
                        hasLocalImage
                          ? hasText
                            ? 'px-2 pb-1 pt-0.5'
                            : 'px-1.5 pt-1 pb-0.5'
                          : ''
                      } ${
                        isUser
                          ? isFailed
                            ? 'text-red-100'
                            : 'text-blue-100'
                          : 'text-gray-400 dark:text-slate-500'
                      }`}
                    >
                      <span>{formatMessageTime(msg.created_at)}</span>
                      {isSending && (
                        <Clock
                          className="w-3 h-3 shrink-0 opacity-90"
                          aria-label="Gönderiliyor"
                        />
                      )}
                      {isFailed && (
                        <AlertCircle
                          className="w-3 h-3 shrink-0"
                          aria-label="Gönderilemedi"
                        />
                      )}
                    </div>
                  </div>

                  {isFailed && (
                    <div
                      role="alert"
                      className="mt-1 flex flex-wrap items-center justify-end gap-2 text-[11px]"
                    >
                      <span className="text-red-600 dark:text-red-400 font-medium">
                        {msg.sendError || 'Gönderilemedi'}
                      </span>
                      {msg.retryPayload && (
                        <button
                          type="button"
                          disabled={streamPhase !== 'idle'}
                          onClick={() =>
                            void executeSend({
                              ...msg.retryPayload!,
                              retryMessageId: msg.id,
                            })
                          }
                          className="inline-flex items-center gap-1 font-semibold text-[#0066FF] dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Tekrar Dene</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismissFailedMessage(msg.id)}
                        className="font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                      >
                        Kaldır
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {streamPhase !== 'idle' && (
            <div className="flex items-end gap-2 justify-start min-w-0 max-w-full">
              <TalkoAiAvatar size="xs" className="mb-0.5 shrink-0" />
              <div className="min-w-0 max-w-[88%] sm:max-w-[78%] overflow-x-hidden [overflow-wrap:anywhere] rounded-[22px] rounded-bl-[6px] px-3.5 py-2.5 bg-white dark:bg-[#132033] border border-blue-200/80 dark:border-blue-900/60 shadow-2xs">
                {streamPhase === 'preparing' && !streamingText ? (
                  <div
                    role="status"
                    aria-label="Talko Spark yanıt hazırlıyor"
                    className="inline-flex items-center gap-1.5 py-1.5 px-1"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#0066FF] animate-bounce [animation-delay:-0.2s] motion-reduce:animate-none" />
                    <span className="w-2 h-2 rounded-full bg-[#0066FF] animate-bounce [animation-delay:-0.1s] motion-reduce:animate-none" />
                    <span className="w-2 h-2 rounded-full bg-[#0066FF] animate-bounce motion-reduce:animate-none" />
                  </div>
                ) : (
                  <TalkoMarkdown content={streamingText} isStreaming tone="incoming" />
                )}
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Composer */}
      <footer className="shrink-0 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 px-3 sm:px-4 py-2.5">
        {composerError && (
          <div
            role="alert"
            className="max-w-3xl mx-auto mb-2 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{composerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setComposerError(null)}
              aria-label="Hata mesajını kapat"
              className="p-0.5 text-red-500 hover:text-red-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {pendingImage && (
          <div className="max-w-3xl mx-auto mb-2 flex items-center gap-2.5 p-2 rounded-xl bg-gray-100 dark:bg-gray-800">
            <img
              src={pendingImage.previewUrl}
              alt="Seçilen görsel önizleme"
              className="w-12 h-12 rounded-lg object-cover shrink-0"
            />
            <span className="text-xs text-gray-700 dark:text-gray-200 truncate flex-1">
              {pendingImage.file.name}
            </span>
            <button
              type="button"
              onClick={() => clearImage(true)}
              aria-label="Görseli kaldır"
              className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="max-w-3xl mx-auto flex items-end gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_IMAGE_ACCEPT}
            onChange={handlePickFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={streamPhase !== 'idle'}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Görsel ekle"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-gray-500 hover:text-[#0066FF] hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <ImagePlus className="w-5 h-5" />
          </button>
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            disabled={streamPhase !== 'idle'}
            placeholder="Talko Spark'a bir şey sor veya görsel ekle..."
            className="flex-1 min-w-0 min-h-[44px] max-h-32 bg-gray-100 dark:bg-gray-800 rounded-2xl px-4 py-2.5 text-[15px] text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#0066FF] resize-none"
          />
          <button
            type="submit"
            disabled={streamPhase !== 'idle' || (!draft.trim() && !pendingImage)}
            aria-label="Gönder"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
          >
            {streamPhase !== 'idle' ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <SendHorizontal className="w-5 h-5" />
            )}
          </button>
        </form>
      </footer>

      <TalkoAiMemoryModal
        open={memoryOpen}
        scope="personal"
        userId={userId}
        onClose={() => setMemoryOpen(false)}
      />
    </section>
  );
};
