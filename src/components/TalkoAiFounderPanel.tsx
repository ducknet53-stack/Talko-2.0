import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useTalkoAi } from '../contexts/TalkoAiContext';
import {
  resetFounderTalkoAiAvatar,
  uploadFounderTalkoAiAvatar,
} from '../lib/talkoAi';
import { TalkoAiAvatar } from './TalkoAiAvatar';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_SIZE_BYTES = 2 * 1024 * 1024;

/**
 * Founder-only panel section ("Talko AI Görünümü").
 * Server & Storage RLS independently verify single-founder identity.
 */
export const TalkoAiFounderPanel: React.FC = () => {
  const { config, avatarUrl, isFounder, applyConfigLocally } = useTalkoAi();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isFounder) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-5 flex items-start gap-3 text-sm text-amber-800 dark:text-amber-200">
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Yetki Gerekli</p>
          <p className="text-xs mt-1">
            Talko Spark profil fotoğrafı yalnızca yetkili kurucu hesabı tarafından değiştirilebilir.
          </p>
        </div>
      </div>
    );
  }

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);

    if (!ALLOWED_TYPES.has(file.type)) {
      setError('Yalnızca PNG, JPG ve WebP görselleri desteklenir.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError('Dosya boyutu en fazla 2 MB olabilir.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!selectedFile || saving) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    const res = await uploadFounderTalkoAiAvatar(selectedFile);
    setSaving(false);

    if (res.error || !res.config) {
      setError(res.error || 'Yükleme başarısız oldu. Mevcut fotoğraf korundu.');
      return;
    }

    applyConfigLocally(res.config);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    if (inputRef.current) inputRef.current.value = '';
    setSuccess(
      'Talko Spark profil fotoğrafı kaydedildi ve tüm kullanıcılar için anında güncellendi.'
    );
  };

  const handleReset = async () => {
    if (resetting || !avatarUrl) return;
    setResetting(true);
    setError(null);
    setSuccess(null);

    const res = await resetFounderTalkoAiAvatar();
    setResetting(false);
    if (res.error || !res.config) {
      setError(res.error || 'Varsayılan görsele dönülemedi.');
      return;
    }
    applyConfigLocally(res.config);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSuccess('Talko Spark varsayılan görsele döndürüldü.');
  };

  return (
    <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 sm:p-6 space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">
            Talko Spark Görünümü
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            DM, grup sohbeti, sohbet ekranı giriş alanı ve canlı yanıt göstergesinde kullanılan
            aktif profil fotoğrafını yönetin. Kullanıcı profillerini etkilemez.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0066FF] dark:text-blue-400">
          <ShieldCheck className="w-4 h-4" />
          <span>Kurucu Yetkisi</span>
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

      {success && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-slate-50 dark:bg-gray-800/40 p-4 flex items-center gap-4">
          <TalkoAiAvatar size="xl" overrideUrl={avatarUrl ?? undefined} />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">
              Aktif Profil Fotoğrafı
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {avatarUrl ? `Özel görsel · Sürüm ${config?.avatar_version ?? 1}` : 'Varsayılan Talko Spark görseli'}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-800/20 p-4 flex items-center gap-4">
          <TalkoAiAvatar size="xl" overrideUrl={previewUrl ?? avatarUrl ?? undefined} />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">
              {previewUrl ? 'Yeni Görsel Önizleme' : 'Önizleme'}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              PNG, JPG veya WebP · En fazla 2 MB
            </p>
          </div>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleSelectFile}
        className="hidden"
      />

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={saving || resetting}
          className="min-h-[44px] px-4 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium text-gray-800 dark:text-gray-100 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <ImagePlus className="w-4 h-4" />
          <span>{avatarUrl ? 'Fotoğrafı Değiştir' : 'Fotoğraf Yükle'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!selectedFile || saving || resetting}
          className="min-h-[44px] px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Kaydet</span>
        </button>

        <button
          type="button"
          onClick={() => void handleReset()}
          disabled={!avatarUrl || saving || resetting}
          className="min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {resetting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RotateCcw className="w-4 h-4" />
          )}
          <span>Varsayılana Dön</span>
        </button>
      </div>
    </section>
  );
};
