import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ReviewDraft } from './fabric-definition.js';

interface Reviews {
  drafts: Map<string, ReviewDraft>;
  update: (key: string, review: ReviewDraft) => void;
}
const Context = createContext<Reviews | null>(null);
// Keep proposals across Studio routes in this tab only. A fresh scan has its own identity.
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [drafts, setDrafts] = useState<Reviews['drafts']>(new Map());
  return (
    <Context.Provider
      value={{
        drafts,
        update: (key, review) => setDrafts((prev) => new Map(prev).set(key, review)),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useDrafts() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing ontology review provider.');
  return value;
}
