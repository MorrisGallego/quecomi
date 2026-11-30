import { createContext, type ReactNode, useContext } from 'react';
import { type DietDB, db as defaultDb } from './db';

const DbContext = createContext<DietDB>(defaultDb);

export function DbProvider({ db, children }: { db: DietDB; children: ReactNode }) {
  return <DbContext.Provider value={db}>{children}</DbContext.Provider>;
}

export function useDb(): DietDB {
  return useContext(DbContext);
}
