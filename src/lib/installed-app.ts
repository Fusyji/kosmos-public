export const INSTALLED_DISPLAY = "(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)";

export function isInstalledApp() {
  return window.matchMedia(INSTALLED_DISPLAY).matches || document.referrer.startsWith("android-app://");
}
