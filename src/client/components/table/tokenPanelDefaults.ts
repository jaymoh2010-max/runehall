/**
 * GM rolls default to whisper-only. Hidden tokens and GM-only scenes also
 * default monster rolls to whisper-only. The GM can still opt individual rolls
 * back into public chat from the panel.
 */
export function defaultSecretRolls(
  tokenHidden: boolean,
  sceneGmOnly: boolean,
  isGm = false
): boolean {
  return isGm || tokenHidden || sceneGmOnly;
}
