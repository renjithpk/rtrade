/**
 * Central registry for incremental feature toggles. The legacy app-shell override has been
 * retired, but we keep this module so future flags can live behind a single import surface.
 */

type FeatureFlag = "appShell" | string;

const STATIC_FLAGS: Record<FeatureFlag, boolean> = Object.freeze({
  appShell: true,
});

export function isFeatureEnabled(flag: FeatureFlag): boolean {
  return STATIC_FLAGS[flag] ?? false;
}

export function listFeatureFlags(): FeatureFlag[] {
  return Object.keys(STATIC_FLAGS);
}
