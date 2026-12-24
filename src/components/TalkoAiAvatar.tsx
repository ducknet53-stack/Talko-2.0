import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useTalkoAi } from '../contexts/TalkoAiContext';

export const DEFAULT_TALKO_SPARK_AVATAR_URL = '/assets/talko-spark.png';

interface TalkoAiAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  overrideUrl?: string | null;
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
 * Uses Founder-configured avatar if set, otherwise /assets/talko-spark.png,
 * and falls back cleanly to a minimal brand icon if no image file is present.
 */
export const TalkoAiAvatar: React.FC<TalkoAiAvatarProps> = ({
  size = 'md',
  overrideUrl,
  className = '',
}) => {
  const { avatarUrl } = useTalkoAi();
  const effectiveUrl =
    overrideUrl !== undefined
      ? overrideUrl
      : avatarUrl || DEFAULT_TALKO_SPARK_AVATAR_URL;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [effectiveUrl]);

  return (
    <div
      className={`rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-gradient-to-br from-[#0066FF] to-sky-500 text-white shadow-2xs ring-1 ring-black/5 dark:ring-white/10 ${SIZE_CLASSES[size]} ${className}`}
    >
      {effectiveUrl && !imgFailed ? (
        <img
          src={effectiveUrl}
          alt="Talko Spark"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Sparkles className={ICON_CLASSES[size]} aria-hidden="true" />
      )}
    </div>
  );
};
