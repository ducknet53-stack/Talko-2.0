import React, { useMemo } from 'react';
import {
  parseAnnouncementFormatting,
  type AnnouncementToken,
} from '../lib/announcementFormatting';

interface FormattedAnnouncementTextProps {
  text: string;
  className?: string;
}

function renderTokens(
  tokens: AnnouncementToken[],
  keyPrefix = 'tok'
): React.ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.type === 'text') {
      return <React.Fragment key={key}>{token.text}</React.Fragment>;
    }
    if (token.type === 'italic') {
      return (
        <em key={key} className="italic">
          {renderTokens(token.children, key)}
        </em>
      );
    }
    return (
      <strong key={key} className="font-bold italic">
        {renderTokens(token.children, key)}
      </strong>
    );
  });
}

export const FormattedAnnouncementText: React.FC<
  FormattedAnnouncementTextProps
> = React.memo(({ text, className = '' }) => {
  const tokens = useMemo(() => parseAnnouncementFormatting(text), [text]);

  return (
    <p
      dir="auto"
      className={`text-[15px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}
    >
      {renderTokens(tokens)}
    </p>
  );
});

FormattedAnnouncementText.displayName = 'FormattedAnnouncementText';
