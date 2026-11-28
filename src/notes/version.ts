declare const __SLOPNOTES_VERSION__: string | undefined;

export const SLOPNOTES_APP_VERSION: string =
  typeof __SLOPNOTES_VERSION__ !== 'undefined' ? __SLOPNOTES_VERSION__ : '2.2.0-dev';
