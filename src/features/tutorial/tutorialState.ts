// Whether the first-visit tutorial was already seen. Kept in the profile
// (perfiles.preferencias.tutorial_visto) so it shows once per account in both editions,
// and in this browser too, so a failed save does not bring it back on every visit.
import type { Profile } from '../../domain/models';

export const TUTORIAL_PREFERENCE = 'tutorial_visto';
/** The Copilot (MCP) tour, shown the first time Settings → Copilot is opened. */
export const MCP_TUTORIAL_PREFERENCE = 'tutorial_mcp_visto';
const localKey = (userId: string, preference: string) =>
  `chambapp:${preference.replaceAll('_', '-')}:${userId}`;

export function tutorialSeen(
  preferences: Profile['preferencias'] | undefined,
  userId: string | null | undefined,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined'
    ? null
    : localStorage,
  preference = TUTORIAL_PREFERENCE,
): boolean {
  if (preferences?.[preference] === true) return true;
  if (!userId || !storage) return false;
  try {
    return storage.getItem(localKey(userId, preference)) === '1';
  } catch {
    return false;
  }
}

export function rememberTutorialSeen(
  userId: string | null | undefined,
  preference = TUTORIAL_PREFERENCE,
) {
  if (!userId) return;
  try {
    localStorage.setItem(localKey(userId, preference), '1');
  } catch {
    // Private mode: the profile keeps it.
  }
}
