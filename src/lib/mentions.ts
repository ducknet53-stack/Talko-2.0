export interface MentionCandidateBase {
  id: string;
  insertHandle: string;
  displayName: string;
  searchTerms: string[];
}

export interface AiMentionCandidate extends MentionCandidateBase {
  kind: 'ai';
  subtitle: string;
}

export interface UserMentionCandidate extends MentionCandidateBase {
  kind: 'user';
  username: string;
  avatarUrl: string | null;
  isVerified?: boolean;
  isOfficial?: boolean;
}

export type MentionCandidate = AiMentionCandidate | UserMentionCandidate;

export interface ActiveMentionMatch {
  start: number;
  end: number;
  query: string;
}

export const TALKO_SPARK_MENTION_CANDIDATE: AiMentionCandidate = {
  kind: 'ai',
  id: '__talko_spark__',
  insertHandle: 'TalkoSpark',
  displayName: 'Talko Spark',
  subtitle: '@TalkoSpark · Resmî Asistan',
  searchTerms: [
    'talkospark',
    'talko spark',
    'talkoai',
    'talko ai',
    'spark',
    'ai',
    'asistan',
  ],
};

const ACTIVE_MENTION_RE = /(?:^|[\s([{"'])@([^\s@]*)$/;
const TOKEN_MENTION_RE =
  /(^|[\s([{"'])(@[A-Za-z0-9_ğüşöçİĞÜŞÖÇ]+(?:[.-][A-Za-z0-9_ğüşöçİĞÜŞÖÇ]+)*)/g;

/**
 * Detects an active @mention token immediately before the caret position.
 * Triggers as soon as `@` is typed at the start of text or after whitespace/punctuation,
 * while ignoring emails such as `name@domain.com`.
 */
export function detectActiveMention(
  text: string,
  caretIndex: number
): ActiveMentionMatch | null {
  const safeCaret = Math.max(0, Math.min(caretIndex, text.length));
  const beforeCaret = text.slice(0, safeCaret);
  const match = beforeCaret.match(ACTIVE_MENTION_RE);
  if (!match) return null;

  const query = match[1] ?? '';
  const start = safeCaret - query.length - 1;
  if (start < 0 || text[start] !== '@') return null;

  return {
    start,
    end: safeCaret,
    query,
  };
}

/**
 * Filters and ranks mention suggestions on every keystroke using Turkish-aware
 * lowercase matching. Talko Spark stays first whenever it matches the query.
 */
export function filterMentionCandidates(
  candidates: MentionCandidate[],
  query: string
): MentionCandidate[] {
  const normalized = query.trim().toLocaleLowerCase('tr-TR');
  if (!normalized) {
    return candidates;
  }

  const normalizedCompact = normalized.replace(/\s+/g, '');

  const scored: Array<{ item: MentionCandidate; score: number }> = [];

  for (const item of candidates) {
    let bestScore = -1;

    for (const rawTerm of item.searchTerms) {
      const term = rawTerm.toLocaleLowerCase('tr-TR');
      const compactTerm = term.replace(/\s+/g, '');

      if (term === normalized || compactTerm === normalizedCompact) {
        bestScore = Math.max(bestScore, 100);
      } else if (
        term.startsWith(normalized) ||
        compactTerm.startsWith(normalizedCompact)
      ) {
        bestScore = Math.max(bestScore, 80);
      } else if (
        term.includes(normalized) ||
        compactTerm.includes(normalizedCompact)
      ) {
        bestScore = Math.max(bestScore, 50);
      }
    }

    if (bestScore >= 0) {
      // Keep Talko Spark prioritized when tied or matching closely
      const aiBonus = item.kind === 'ai' ? 50 : 0;
      scored.push({ item, score: bestScore + aiBonus });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.item);
}

/**
 * Replaces the active `@query` slice with `@handle ` and places the caret right after it.
 */
export function applyMentionSelection(
  text: string,
  start: number,
  end: number,
  insertHandle: string
): { nextText: string; nextCursor: number } {
  const insertion = `@${insertHandle}`;
  const after = text.slice(end);
  const needsSpace = after.length === 0 || !/^\s/.test(after);
  const suffix = needsSpace ? ' ' : '';
  const nextText = `${text.slice(0, start)}${insertion}${suffix}${after}`;
  const nextCursor = start + insertion.length + 1;
  return { nextText, nextCursor };
}

export interface TextMentionPart {
  type: 'text' | 'ai-mention' | 'user-mention';
  value: string;
}

/**
 * Splits a message string into plain text and safe mention segments for React rendering.
 */
export function splitTextWithMentions(text: string): TextMentionPart[] {
  if (!text || !text.includes('@')) {
    return [{ type: 'text', value: text }];
  }

  const parts: TextMentionPart[] = [];
  let lastIndex = 0;

  TOKEN_MENTION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_MENTION_RE.exec(text)) !== null) {
    const prefix = match[1] ?? '';
    const mention = match[2] ?? '';
    const mentionStart = match.index + prefix.length;

    if (mentionStart > lastIndex) {
      parts.push({
        type: 'text',
        value: text.slice(lastIndex, mentionStart),
      });
    }

    const handleLower = mention.slice(1).toLowerCase();
    const isAi = handleLower === 'talkospark' || handleLower === 'talkoai';
    parts.push({
      type: isAi ? 'ai-mention' : 'user-mention',
      value: mention,
    });

    lastIndex = mentionStart + mention.length;
  }

  if (lastIndex < text.length) {
    parts.push({
      type: 'text',
      value: text.slice(lastIndex),
    });
  }

  return parts.length > 0 ? parts : [{ type: 'text', value: text }];
}
