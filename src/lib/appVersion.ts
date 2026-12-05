declare const __APP_VERSION__: string | undefined;

/** Version of the app, injected at build time from package.json (release-please). */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'dev';
