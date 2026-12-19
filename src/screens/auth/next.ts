import { RETURN_PARAM, safeReturnPath } from '../../app/returnPath';
import { useLocation } from '../../app/router';

/**
 * `next=<path>` of the current URL when it is a safe deep link (review M1), so moving between
 * log in, register and back keeps it; the shell follows it once the player is signed in.
 */
export function keptNext(search: string = useLocation.getState().search): string | undefined {
  const next = safeReturnPath(new URLSearchParams(search).get(RETURN_PARAM));
  return next ? new URLSearchParams({ [RETURN_PARAM]: next }).toString() : undefined;
}
