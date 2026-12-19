import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Image as ImageIcon,
  Loader2,
  Move,
  Palette,
  RotateCcw,
  SunMedium,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEFAULT_WALLPAPER_SETTINGS,
  validateWallpaperInputFile,
} from '../lib/chatWallpapers';
import { CHAT_THEME_OPTIONS, getChatThemeOption } from '../lib/winterFestival';
import type {
  ChatThemeKey,
  ChatWallpaperSettings,
  ConversationWallpaper,
} from '../types/talko';

type ThemeModalTab = 'color' | 'photo';

interface ChatThemeModalProps {
  open: boolean;
  chatTitle: string;
  activeChatTheme: ChatThemeKey;
  activeWallpaper: ConversationWallpaper | null;
  activeWallpaperUrl: string | null;
  onClose: () => void;
  onSelectColorTheme: (theme: ChatThemeKey) => Promise<void> | void;
  onSaveWallpaper: (params: {
    file: File;
    settings: ChatWallpaperSettings;
    cropAspect: number;
  }) => Promise<string | null>;
  onUpdateWallpaperSettings: (
    settings: ChatWallpaperSettings
  ) => Promise<string | null>;
  onRemoveWallpaper: () => Promise<string | null>;
}

const PREVIEW_ASPECT = 9 / 14;

/**
 * Computes CSS transform-based positioning so dragging & zooming in the preview
 * frame mirrors `computeWallpaperCropRect` cleanly across portrait/landscape images.
 */
function computePreviewImageStyle(params: {
  naturalWidth: number;
  naturalHeight: number;
  containerAspect: number;
  zoom: number;
  posX: number;
  posY: number;
}): React.CSSProperties {
  const { naturalWidth, naturalHeight, containerAspect, zoom, posX, posY } = params;
  if (!naturalWidth || !naturalHeight) {
    return {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      objectPosition: `${posX}% ${posY}%`,
      transform: `scale(${zoom})`,
      transformOrigin: `${posX}% ${posY}%`,
    };
  }

  const sourceAspect = naturalWidth / naturalHeight;
  let baseWidthPct = 100;
  let baseHeightPct = 100;

  if (sourceAspect > containerAspect) {
    baseHeightPct = 100;
    baseWidthPct = (sourceAspect / containerAspect) * 100;
  } else {
    baseWidthPct = 100;
    baseHeightPct = (containerAspect / sourceAspect) * 100;
  }

  const renderedWidthPct = baseWidthPct * zoom;
  const renderedHeightPct = baseHeightPct * zoom;
  const overflowX = Math.max(0, renderedWidthPct - 100);
  const overflowY = Math.max(0, renderedHeightPct - 100);

  return {
    position: 'absolute',
    width: `${renderedWidthPct}%`,
    height: `${renderedHeightPct}%`,
    left: `${-(overflowX * (posX / 100))}%`,
    top: `${-(overflowY * (posY / 100))}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    pointerEvents: 'none',
  };
}

export const ChatThemeModal: React.FC<ChatThemeModalProps> = ({
  open,
  chatTitle,
  activeChatTheme,
  activeWallpaper,
  activeWallpaperUrl,
  onClose,
  onSelectColorTheme,
  onSaveWallpaper,
  onUpdateWallpaperSettings,
  onRemoveWallpaper,
}) => {
  const [tab, setTab] = useState<ThemeModalTab>('color');
  const [pendingColorTheme, setPendingColorTheme] =
    useState<ChatThemeKey>(activeChatTheme);
  const [savingColor, setSavingColor] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(
    null
  );
  const [imgDimensions, setImgDimensions] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [settings, setSettings] = useState<ChatWallpaperSettings>(
    DEFAULT_WALLPAPER_SETTINGS
  );
  const [error, setError] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewFrameRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const dragOriginRef = useRef<{
    x: number;
    y: number;
    posX: number;
    posY: number;
  } | null>(null);
  const pinchOriginRef = useRef<{
    distance: number;
    zoom: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setPendingColorTheme(activeChatTheme);
    setTab(activeWallpaper ? 'photo' : 'color');
    setSettings(activeWallpaper?.settings ?? DEFAULT_WALLPAPER_SETTINGS);
    setError(null);
    setSelectedFile(null);
    setImgDimensions({ width: 0, height: 0 });
    setSelectedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [open, activeChatTheme, activeWallpaper]);

  useEffect(() => {
    return () => {
      if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
      }
    };
  }, [selectedPreviewUrl]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !savingPhoto && !removingPhoto) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, savingPhoto, removingPhoto]);

  const displayedPhotoUrl = selectedPreviewUrl ?? activeWallpaperUrl ?? null;
  const isEditingNewPhoto = Boolean(selectedFile && selectedPreviewUrl);
  const canAdjustCrop = isEditingNewPhoto;
  const previewColorOption = useMemo(
    () => getChatThemeOption(pendingColorTheme),
    [pendingColorTheme]
  );

  if (!open) return null;

  const hasSavedSettingsChanged = Boolean(
    activeWallpaper &&
      !isEditingNewPhoto &&
      activeWallpaper.settings.dim !== settings.dim
  );

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const validation = validateWallpaperInputFile(file);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    setError(null);
    if (selectedPreviewUrl) {
      URL.revokeObjectURL(selectedPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setSelectedPreviewUrl(nextUrl);
    setImgDimensions({ width: 0, height: 0 });
    setSettings({
      dim: activeWallpaper?.settings.dim ?? DEFAULT_WALLPAPER_SETTINGS.dim,
      zoom: 1,
      posX: 50,
      posY: 50,
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canAdjustCrop || !previewFrameRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (activePointersRef.current.size === 1) {
      setIsDragging(true);
      dragOriginRef.current = {
        x: event.clientX,
        y: event.clientY,
        posX: settings.posX,
        posY: settings.posY,
      };
      pinchOriginRef.current = null;
    } else if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchOriginRef.current = { distance: Math.max(10, dist), zoom: settings.zoom };
      dragOriginRef.current = null;
      setIsDragging(false);
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canAdjustCrop || !previewFrameRef.current) return;
    if (!activePointersRef.current.has(event.pointerId)) return;
    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (activePointersRef.current.size === 2 && pinchOriginRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scale = dist / pinchOriginRef.current.distance;
      const nextZoom = Number(
        Math.min(3, Math.max(1, pinchOriginRef.current.zoom * scale)).toFixed(2)
      );
      setSettings((prev) => ({ ...prev, zoom: nextZoom }));
      return;
    }

    if (activePointersRef.current.size === 1 && dragOriginRef.current) {
      const rect = previewFrameRef.current.getBoundingClientRect();
      const sourceAspect =
        imgDimensions.width && imgDimensions.height
          ? imgDimensions.width / imgDimensions.height
          : PREVIEW_ASPECT;
      const containerAspect = rect.width / Math.max(1, rect.height);
      const baseW =
        sourceAspect > containerAspect
          ? rect.width * (sourceAspect / containerAspect)
          : rect.width;
      const baseH =
        sourceAspect > containerAspect
          ? rect.height
          : rect.height * (containerAspect / sourceAspect);
      const overflowPxX = Math.max(0, baseW * settings.zoom - rect.width);
      const overflowPxY = Math.max(0, baseH * settings.zoom - rect.height);

      const dx = event.clientX - dragOriginRef.current.x;
      const dy = event.clientY - dragOriginRef.current.y;

      const nextPosX =
        overflowPxX > 1
          ? Math.min(
              100,
              Math.max(0, dragOriginRef.current.posX - (dx / overflowPxX) * 100)
            )
          : 50;
      const nextPosY =
        overflowPxY > 1
          ? Math.min(
              100,
              Math.max(0, dragOriginRef.current.posY - (dy / overflowPxY) * 100)
            )
          : 50;

      setSettings((prev) => ({
        ...prev,
        posX: Number(nextPosX.toFixed(2)),
        posY: Number(nextPosY.toFixed(2)),
      }));
    }
  };

  const handlePointerUpOrCancel = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    activePointersRef.current.delete(event.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchOriginRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      dragOriginRef.current = null;
      setIsDragging(false);
    }
  };

  const handleApplyColorTheme = async () => {
    if (savingColor) return;
    setSavingColor(true);
    setError(null);
    try {
      await onSelectColorTheme(pendingColorTheme);
      onClose();
    } finally {
      setSavingColor(false);
    }
  };

  const handleSavePhoto = async () => {
    if (savingPhoto || removingPhoto) return;
    setError(null);

    if (isEditingNewPhoto && selectedFile) {
      setSavingPhoto(true);
      const rect = previewFrameRef.current?.getBoundingClientRect();
      const cropAspect =
        rect && rect.height > 0 ? rect.width / rect.height : PREVIEW_ASPECT;
      const err = await onSaveWallpaper({
        file: selectedFile,
        settings,
        cropAspect,
      });
      setSavingPhoto(false);
      if (err) {
        setError(err);
        return;
      }
      onClose();
      return;
    }

    if (hasSavedSettingsChanged) {
      setSavingPhoto(true);
      const err = await onUpdateWallpaperSettings(settings);
      setSavingPhoto(false);
      if (err) {
        setError(err);
        return;
      }
      onClose();
    }
  };

  const handleRemoveWallpaperClick = async () => {
    if (removingPhoto || savingPhoto) return;
    setError(null);

    if (isEditingNewPhoto && !activeWallpaper) {
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
      setSelectedFile(null);
      setSelectedPreviewUrl(null);
      setSettings(DEFAULT_WALLPAPER_SETTINGS);
      return;
    }

    setRemovingPhoto(true);
    const err = await onRemoveWallpaper();
    setRemovingPhoto(false);
    if (err) {
      setError(err);
      return;
    }
    if (selectedPreviewUrl) {
      URL.revokeObjectURL(selectedPreviewUrl);
    }
    setSelectedFile(null);
    setSelectedPreviewUrl(null);
    setSettings(DEFAULT_WALLPAPER_SETTINGS);
  };

  const busy = savingColor || savingPhoto || removingPhoto;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
      onClick={() => {
        if (!busy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-theme-modal-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[92dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-3xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2
              id="chat-theme-modal-title"
              className="font-display text-base font-bold text-gray-900 dark:text-white truncate"
            >
              Sohbet Teması
            </h2>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {chatTitle} · Tüm sohbet katılımcılarında ortak görünür
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Sohbet teması penceresini kapat"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher: Renk | Fotoğraf */}
        <div className="px-5 pt-3.5 pb-2 shrink-0">
          <div
            role="tablist"
            aria-label="Tema türü"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-gray-800/90 border border-slate-200/75 dark:border-gray-700/75"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'color'}
              onClick={() => {
                setError(null);
                setTab('color');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                tab === 'color'
                  ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Palette className="w-3.5 h-3.5 shrink-0" />
              <span>Renk</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'photo'}
              onClick={() => {
                setError(null);
                setTab('photo');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                tab === 'photo'
                  ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Fotoğraf</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll px-5 pb-4 space-y-3.5">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/35 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Chat Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-gray-500 dark:text-gray-400">
              <span>Canlı Önizleme</span>
              {tab === 'photo' && canAdjustCrop && (
                <span className="inline-flex items-center gap-1 text-[#0066FF] dark:text-sky-300">
                  <Move className="w-3 h-3" />
                  Sürükle ve yakınlaştır
                </span>
              )}
            </div>

            <div
              ref={previewFrameRef}
              onPointerDown={tab === 'photo' ? handlePointerDown : undefined}
              onPointerMove={tab === 'photo' ? handlePointerMove : undefined}
              onPointerUp={
                tab === 'photo' ? handlePointerUpOrCancel : undefined
              }
              onPointerCancel={
                tab === 'photo' ? handlePointerUpOrCancel : undefined
              }
              className={`relative mx-auto w-full max-w-[260px] aspect-[9/14] max-h-[290px] sm:max-h-[310px] rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 shadow-sm ${
                previewColorOption.viewportClass
              } ${
                tab === 'photo' && canAdjustCrop
                  ? isDragging
                    ? 'cursor-grabbing touch-none'
                    : 'cursor-grab touch-none'
                  : ''
              }`}
            >
              {/* Photo layer (shown when photo tab has an image OR color tab when active wallpaper exists) */}
              {displayedPhotoUrl && tab === 'photo' && (
                <>
                  <img
                    src={displayedPhotoUrl}
                    alt="Seçilen sohbet arka planı önizlemesi"
                    draggable={false}
                    onLoad={(e) => {
                      const target = e.currentTarget;
                      setImgDimensions({
                        width: target.naturalWidth,
                        height: target.naturalHeight,
                      });
                    }}
                    style={
                      isEditingNewPhoto
                        ? computePreviewImageStyle({
                            naturalWidth: imgDimensions.width,
                            naturalHeight: imgDimensions.height,
                            containerAspect: PREVIEW_ASPECT,
                            zoom: settings.zoom,
                            posX: settings.posX,
                            posY: settings.posY,
                          })
                        : {
                            position: 'absolute',
                            inset: 0,
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            objectPosition: `${settings.posX}% ${settings.posY}%`,
                            transform:
                              settings.zoom !== 1
                                ? `scale(${settings.zoom})`
                                : undefined,
                            transformOrigin: `${settings.posX}% ${settings.posY}%`,
                            userSelect: 'none',
                            pointerEvents: 'none',
                          }
                    }
                  />
                  {/* Brightness / Dimming scrim overlay */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 transition-colors duration-75"
                    style={{
                      backgroundColor: `rgba(6, 12, 24, ${settings.dim / 100})`,
                    }}
                  />
                </>
              )}

              {/* Subtle sample message bubbles for readability check */}
              <div className="relative z-10 h-full p-3 flex flex-col justify-between pointer-events-none select-none">
                <div className="flex justify-center pt-1">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/85 dark:bg-[#131F33]/90 text-slate-600 dark:text-slate-300 border border-slate-200/75 dark:border-slate-700/70">
                    Bugün
                  </span>
                </div>

                <div className="space-y-2 pb-1">
                  <div
                    className={`max-w-[84%] px-3 py-2 rounded-2xl rounded-bl-sm text-[11.5px] leading-snug transition-colors ${previewColorOption.incomingBubbleClass}`}
                  >
                    <p>Bu sohbetin yeni görünümü nasıl olmuş?</p>
                    <div
                      className={`mt-1 flex items-center justify-end text-[9.5px] leading-none tabular-nums ${previewColorOption.incomingMetaClass}`}
                    >
                      <span>14:22</span>
                    </div>
                  </div>
                  <div
                    className={`ml-auto max-w-[84%] px-3 py-2 rounded-2xl rounded-br-sm text-[11.5px] leading-snug transition-colors ${previewColorOption.outgoingBubbleClass}`}
                  >
                    <p>Harika görünüyor, mesajlar çok net okunuyor!</p>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[9.5px] leading-none tabular-nums ${previewColorOption.outgoingMetaClass}`}
                    >
                      <span>14:23</span>
                      <CheckCheck
                        className={`w-3 h-3 shrink-0 ${previewColorOption.outgoingReadTickClass}`}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {tab === 'color' ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                {CHAT_THEME_OPTIONS.map((option) => {
                  const selected = pendingColorTheme === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingColorTheme(option.key)}
                      className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center justify-between gap-2.5 text-sm font-semibold transition-all cursor-pointer ${
                        selected
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-sky-300 ring-1 ring-[#0066FF]/50'
                          : 'bg-gray-50 dark:bg-gray-800/60 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-5 h-5 rounded-full shrink-0 border border-black/10 dark:border-white/15 ${option.swatchClass}`}
                        />
                        <span className="truncate">{option.label}</span>
                      </span>
                      {selected && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {activeWallpaper && (
                <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/75 dark:bg-amber-950/30 p-3 flex items-center justify-between gap-2.5">
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                    Bu sohbette ortak bir fotoğraf arka planı aktif. Saf rengi
                    görmek için fotoğrafı kaldırabilirsiniz.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveWallpaperClick()}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-amber-300/70 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {removingPhoto ? 'Kaldırılıyor...' : 'Kaldır'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Native Android & iOS gallery file picker */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                aria-label="Galeriden sohbet arka plan fotoğrafı seç"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/55 dark:hover:bg-blue-900/55 text-[#0066FF] dark:text-sky-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>
                    {displayedPhotoUrl
                      ? 'Galeriden Değiştir'
                      : 'Galeriden Fotoğraf Seç'}
                  </span>
                </button>

                {(activeWallpaper || isEditingNewPhoto) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveWallpaperClick()}
                    aria-label="Arka plan fotoğrafını kaldır"
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/75 hover:bg-red-100 dark:bg-red-950/25 dark:hover:bg-red-950/45 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {removingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Kaldır</span>
                  </button>
                )}
              </div>

              {/* Zoom control (active while cropping a newly selected photo) */}
              {isEditingNewPhoto && (
                <div className="rounded-xl bg-gray-50 dark:bg-gray-800/55 border border-gray-200/80 dark:border-gray-700/75 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5">
                      <ZoomIn className="w-3.5 h-3.5 text-[#0066FF] dark:text-sky-400" />
                      Yakınlaştırma
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#0066FF] dark:text-sky-300 tabular-nums">
                        {Math.round(settings.zoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            zoom: 1,
                            posX: 50,
                            posY: 50,
                          }))
                        }
                        className="text-[11px] font-semibold text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Sıfırla
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      aria-label="Uzaklaştır"
                      onClick={() =>
                        setSettings((prev) => ({
                          ...prev,
                          zoom: Number(Math.max(1, prev.zoom - 0.15).toFixed(2)),
                        }))
                      }
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={settings.zoom}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          zoom: Number(e.target.value),
                        }))
                      }
                      aria-label="Fotoğraf yakınlaştırma"
                      className="flex-1 accent-[#0066FF] cursor-pointer"
                    />
                    <button
                      type="button"
                      aria-label="Yakınlaştır"
                      onClick={() =>
                        setSettings((prev) => ({
                          ...prev,
                          zoom: Number(Math.min(3, prev.zoom + 0.15).toFixed(2)),
                        }))
                      }
                      className="w-8 h-8 rounded-lg flex items-center justify-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Brightness / Dimming slider */}
              {displayedPhotoUrl && (
                <div className="rounded-xl bg-gray-50 dark:bg-gray-800/55 border border-gray-200/80 dark:border-gray-700/75 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5">
                      <SunMedium className="w-3.5 h-3.5 text-[#0066FF] dark:text-sky-400" />
                      Arka Plan Karartma
                    </span>
                    <span className="font-semibold text-[#0066FF] dark:text-sky-300 tabular-nums">
                      %{settings.dim}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={2}
                    value={settings.dim}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        dim: Number(e.target.value),
                      }))
                    }
                    aria-label="Arka plan karartma oranı"
                    className="w-full accent-[#0066FF] cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-[10.5px] text-gray-500 dark:text-gray-400">
                    <span>Daha parlak</span>
                    <span>Daha koyu</span>
                  </div>
                </div>
              )}

              {!displayedPhotoUrl && (
                <p className="text-[11px] text-center text-gray-500 dark:text-gray-400 leading-relaxed">
                  Fotoğraf private depolama alanında saklanır, sıkıştırılır ve
                  yalnızca bu sohbetin katılımcılarıyla anlık paylaşılır.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer disabled:opacity-50"
          >
            İptal
          </button>

          {tab === 'color' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplyColorTheme()}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingColor && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Rengi Uygula</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || (!isEditingNewPhoto && !hasSavedSettingsChanged)}
              onClick={() => void handleSavePhoto()}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {savingPhoto && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {savingPhoto
                  ? 'Kaydediliyor...'
                  : isEditingNewPhoto
                    ? 'Uygula ve Kaydet'
                    : 'Kaydet'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
