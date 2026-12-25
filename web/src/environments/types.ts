/** Page configuration, chosen at build time (angular.json fileReplacements). Values are public. */
export interface Environment {
  readonly production: boolean;
  /** REST API base, https in production. */
  readonly apiBase: string;
  /** WebSocket URL, wss in production. */
  readonly wsUrl: string;
  /** Null hides the App Store link. */
  readonly appStoreUrl: string | null;
  /** Numeric App Store id for the Smart App Banner on /ask; null leaves the banner out. */
  readonly appStoreAppId: string | null;
  /** Null hides the Play Store link. */
  readonly playStoreUrl: string | null;
  /** Android package, for "Open the app" on /ask. */
  readonly androidPackage: string;
}
