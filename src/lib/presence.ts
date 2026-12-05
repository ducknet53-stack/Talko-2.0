export interface PresenceStatusInfo {
  isOnline: boolean;
  label: string;
}

export interface TypingUserInfo {
  id: string;
  displayName: string;
}

export function formatLastSeenStatus(params: {
  isOnline: boolean;
  lastSeenAt?: string | null;
  now?: Date;
}): PresenceStatusInfo {
  if (params.isOnline) {
    return {
      isOnline: true,
      label: 'Çevrimiçi',
    };
  }

  if (!params.lastSeenAt) {
    return {
      isOnline: false,
      label: 'Son görülme bilinmiyor',
    };
  }

  const parsed = new Date(params.lastSeenAt);
  if (Number.isNaN(parsed.getTime())) {
    return {
      isOnline: false,
      label: 'Son görülme bilinmiyor',
    };
  }

  const current = params.now ?? new Date();
  const hours = String(parsed.getHours()).padStart(2, '0');
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  const timeStr = `${hours}:${minutes}`;

  const isToday =
    parsed.getFullYear() === current.getFullYear() &&
    parsed.getMonth() === current.getMonth() &&
    parsed.getDate() === current.getDate();

  if (isToday) {
    return {
      isOnline: false,
      label: `Bugün ${timeStr}`,
    };
  }

  const yesterday = new Date(current);
  yesterday.setDate(current.getDate() - 1);

  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();

  if (isYesterday) {
    return {
      isOnline: false,
      label: `Dün ${timeStr}`,
    };
  }

  const dateStr = parsed.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return {
    isOnline: false,
    label: `${dateStr}, ${timeStr}`,
  };
}

export function formatTypingIndicator(params: {
  mode: 'chat' | 'group';
  typingUsers: TypingUserInfo[];
}): string | null {
  const { mode, typingUsers } = params;
  if (typingUsers.length === 0) return null;

  if (mode === 'chat') {
    return 'Yazıyor…';
  }

  if (typingUsers.length === 1) {
    return `${typingUsers[0].displayName} yazıyor…`;
  }

  if (typingUsers.length === 2) {
    return `${typingUsers[0].displayName} ve ${typingUsers[1].displayName} yazıyor…`;
  }

  return 'Birden fazla kişi yazıyor…';
}

export function formatTypingBubbleLabel(
  typingUsers: TypingUserInfo[]
): string | null {
  if (typingUsers.length === 0) return null;

  if (typingUsers.length === 1) {
    return `${typingUsers[0].displayName} yazıyor`;
  }

  if (typingUsers.length === 2) {
    return `${typingUsers[0].displayName} ve ${typingUsers[1].displayName} yazıyor`;
  }

  return `${typingUsers[0].displayName}, ${typingUsers[1].displayName} ve ${typingUsers.length - 2} kişi daha yazıyor`;
}

export function buildTypingChannelTopic(params: {
  mode: 'chat' | 'group';
  currentUserId: string;
  otherUserId?: string | null;
  conversationId?: string | null;
}): string | null {
  if (params.mode === 'group') {
    return params.conversationId
      ? `talko-typing:group:${params.conversationId}`
      : null;
  }

  if (!params.otherUserId || params.otherUserId === params.currentUserId) {
    return null;
  }

  const pairKey = [params.currentUserId, params.otherUserId].sort().join(':');
  return `talko-typing:dm:${pairKey}`;
}
