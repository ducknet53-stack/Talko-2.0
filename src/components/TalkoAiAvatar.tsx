import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useTalkoAi } from '../contexts/TalkoAiContext';

export const DEFAULT_TALKO_SPARK_AVATAR_URL = '/assets/talko-spark.png';

// Remember URLs that already failed so mounts don't keep firing repeat 404s.
const failedAvatarUrls = new Set<string>();

interface TalkoAiAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  overrideUrl?: string | null;
  priority?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TalkoAiAvatarProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-9 h-9',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
  xl: 'w-20 h-20',
};

const ICON_CLASSES: Record<NonNullable<TalkoAiAvatarProps['size']>, string> = {
  xs: 'w-4 h-4',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-6 h-6',
  xl: 'w-9 h-9',
};

/**
 * Renders the Talko Spark avatar independently from user profile photos.
 * Uses Founder-configured avatar immediately (cached + preloaded),
 * falls back to /assets/talko-spark.png once config confirms no override,
 * and shows a minimal brand icon if no image asset is available.
 */
export const TalkoAiAvatar: React.FC<TalkoAiAvatarProps> = ({
  size = 'md',
  overrideUrl,
  priority = false,
  className = '',
}) => {
  const { avatarUrl, configLoaded } = useTalkoAi();
  const effectiveUrl =
    overrideUrl !== undefined
      ? overrideUrl
      : avatarUrl || (configLoaded ? DEFAULT_TALKO_SPARK_AVATAR_URL : null);
  const [imgFailed, setImgFailed] = useState<boolean>(() =>
    Boolean(effectiveUrl && failedAvatarUrls.has(effectiveUrl))
  );

  useEffect(() => {
    setImgFailed(Boolean(effectiveUrl && failedAvatarUrls.has(effectiveUrl)));
  }, [effectiveUrl]);

  return (
    <div
      className={`rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-gradient-to-br from-[#0066FF] to-sky-500 text-white shadow-2xs ring-1 ring-black/5 dark:ring-white/10 ${SIZE_CLASSES[size]} ${className}`}
    >
      {effectiveUrl && !imgFailed ? (
        <img
          src={effectiveUrl}
          alt="Talko Spark"
          loading="eager"
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          referrerPolicy="no-referrer"
          onError={() => {
            failedAvatarUrls.add(effectiveUrl);
            setImgFailed(true);
          }}
          className="w-full h-full object-cover"
        />
      ) : (
        <Sparkles className={ICON_CLASSES[size]} aria-hidden="true" />
      )}
    </div>
  );
};
