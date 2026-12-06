export type AnnouncementToken =
  | { type: 'text'; text: string }
  | { type: 'italic'; children: AnnouncementToken[] }
  | { type: 'boldItalic'; children: AnnouncementToken[] };

const WORD_CHAR_REGEX = /[\p{L}\p{N}]/u;
const MAX_PARSE_DEPTH = 4;

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && WORD_CHAR_REGEX.test(ch));
}

function isWhitespace(ch: string | undefined): boolean {
  return Boolean(ch && /\s/.test(ch));
}

function findClosingDelimiter(
  text: string,
  startFrom: number,
  delimiter: '***' | '*' | '_'
): number {
  const delimLen = delimiter.length;

  for (let i = startFrom; i <= text.length - delimLen; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') {
      return -1;
    }

    if (!text.startsWith(delimiter, i)) {
      continue;
    }

    // Kapanış işaretinden hemen önce boşluk olamaz ve içerik boş olamaz
    if (i === startFrom || isWhitespace(text[i - 1])) {
      continue;
    }

    if (delimiter === '*') {
      // ** veya *** içinde tek * kapanışı sayma
      if (text[i + 1] === '*' || text[i - 1] === '*') {
        continue;
      }
    } else if (delimiter === '_') {
      if (text[i + 1] === '_' || text[i - 1] === '_') {
        continue;
      }
      // Kelime ortasındaki alt çizgileri (ör. @kullanici_adi) kapatma
      if (isWordChar(text[i + 1])) {
        continue;
      }
    }

    const inner = text.slice(startFrom, i);
    if (inner.trim().length === 0) {
      continue;
    }

    return i;
  }

  return -1;
}

function appendTextToken(tokens: AnnouncementToken[], value: string) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text') {
    last.text += value;
  } else {
    tokens.push({ type: 'text', text: value });
  }
}

export function parseAnnouncementFormatting(
  input: string,
  depth = 0
): AnnouncementToken[] {
  if (!input) return [];
  if (depth >= MAX_PARSE_DEPTH) {
    return [{ type: 'text', text: input }];
  }

  const tokens: AnnouncementToken[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // 1. ***kalın ve italik***
    if (ch === '*' && input.startsWith('***', i)) {
      const nextAfterMarker = input[i + 3];
      if (
        nextAfterMarker &&
        nextAfterMarker !== '*' &&
        nextAfterMarker !== '\n' &&
        nextAfterMarker !== '\r' &&
        !isWhitespace(nextAfterMarker)
      ) {
        const closeIdx = findClosingDelimiter(input, i + 3, '***');
        if (closeIdx !== -1) {
          const inner = input.slice(i + 3, closeIdx);
          tokens.push({
            type: 'boldItalic',
            children: parseAnnouncementFormatting(inner, depth + 1),
          });
          i = closeIdx + 3;
          continue;
        }
      }

      appendTextToken(tokens, '***');
      i += 3;
      continue;
    }

    // 2. Çift yıldız (**) desteklenmediği için düz metin olarak koru
    if (ch === '*' && input.startsWith('**', i)) {
      appendTextToken(tokens, '**');
      i += 2;
      continue;
    }

    // 3. *italik*
    if (ch === '*') {
      const nextAfterMarker = input[i + 1];
      if (
        nextAfterMarker &&
        nextAfterMarker !== '*' &&
        nextAfterMarker !== '\n' &&
        nextAfterMarker !== '\r' &&
        !isWhitespace(nextAfterMarker)
      ) {
        const closeIdx = findClosingDelimiter(input, i + 1, '*');
        if (closeIdx !== -1) {
          const inner = input.slice(i + 1, closeIdx);
          tokens.push({
            type: 'italic',
            children: parseAnnouncementFormatting(inner, depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }

      appendTextToken(tokens, '*');
      i += 1;
      continue;
    }

    // 4. _italik_ (kelime içi alt çizgileri bozmadan)
    if (ch === '_') {
      if (input.startsWith('__', i)) {
        appendTextToken(tokens, '__');
        i += 2;
        continue;
      }

      const prevChar = i > 0 ? input[i - 1] : undefined;
      const nextAfterMarker = input[i + 1];
      if (
        !isWordChar(prevChar) &&
        nextAfterMarker &&
        nextAfterMarker !== '_' &&
        nextAfterMarker !== '\n' &&
        nextAfterMarker !== '\r' &&
        !isWhitespace(nextAfterMarker)
      ) {
        const closeIdx = findClosingDelimiter(input, i + 1, '_');
        if (closeIdx !== -1) {
          const inner = input.slice(i + 1, closeIdx);
          tokens.push({
            type: 'italic',
            children: parseAnnouncementFormatting(inner, depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }

      appendTextToken(tokens, '_');
      i += 1;
      continue;
    }

    // Düz metin parçasını bir sonraki olası işaretçiye kadar tek seferde oku
    let nextSpecial = i + 1;
    while (
      nextSpecial < input.length &&
      input[nextSpecial] !== '*' &&
      input[nextSpecial] !== '_'
    ) {
      nextSpecial += 1;
    }
    appendTextToken(tokens, input.slice(i, nextSpecial));
    i = nextSpecial;
  }

  return tokens;
}
