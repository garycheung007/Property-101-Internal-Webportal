export const PORTAL_UPDATED_MESSAGE = 'The portal has been updated. Please press F5 and try again.';

// Publishing removes the old version's files, so a page opened before then can no longer load
// the parts it fetches on demand. The wording of the error differs between browsers.
export const isPortalUpdatedError = (e: unknown): boolean =>
  e instanceof Error && /dynamically imported module|importing a module script failed/i.test(e.message);
