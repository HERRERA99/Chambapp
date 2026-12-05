import { readableError } from '../lib/supabase/errors';
import { tx } from './tx';

/**
 * readableError (shared with the extension, always Spanish) in the current language.
 * Messages with variable parts that are not in the catalog stay in Spanish.
 */
export const translateError = (cause: unknown) => tx(readableError(cause));
