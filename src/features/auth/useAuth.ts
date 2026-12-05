import { useContext } from 'react';
import { AuthContext } from './AuthContext';
import { tx } from '../../i18n/tx.ts';

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error(tx('useAuth necesita un AuthProvider.'));
  return context;
}
