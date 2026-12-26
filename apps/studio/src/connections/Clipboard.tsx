import { CopyRegular, CheckmarkRegular } from '@fluentui/react-icons';
import { useState } from 'react';

export function Copy({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<'copied' | 'failed'>();
  return (
    <span className="cx-copy">
      <button
        type="button"
        className="button-link"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(
            () => setResult('copied'),
            () => setResult('failed'),
          );
          if (!navigator.clipboard) setResult('failed');
        }}
        aria-label={label}
      >
        {result === 'copied' ? <CheckmarkRegular /> : <CopyRegular />}
        {result === 'copied' ? 'Copied' : label}
      </button>
      {result === 'failed' && <small role="alert">Select the text and copy it manually.</small>}
    </span>
  );
}
