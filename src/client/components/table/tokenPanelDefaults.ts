/**
 * Hidden tokens and GM-only scenes default monster rolls to whisper-only. The
 * GM can still opt individual rolls back into public chat from the panel.
 */
export function defaultSecretRolls(tokenHidden: boolean, sceneGmOnly: boolean): boolean {
  return tokenHidden || sceneGmOnly;
}
