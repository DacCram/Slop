/**
 * Tailwind config for the SlopNotes web build (vite.notes.config.ts).
 *
 * Same theme, variants and plugins as tailwind.config.js, but it scans only the
 * sources the notes app is built from, so the notes stylesheet no longer carries
 * utilities that only the other app in src/ uses. Notes code reaches outside
 * src/notes only into src/lib (plus the type-only src/types.ts) and builds no
 * class names dynamically. If notes starts rendering UI from another folder in
 * src/, add that folder here or its classes will be missing from the build.
 */
import base from './tailwind.config.js';

/** @type {import('tailwindcss').Config} */
export default {
  ...base,
  content: {
    // Resolve the globs from this file's folder, not from the shell's cwd.
    relative: true,
    files: [
      './notes-web/index.html',
      './src/notes/**/*.{ts,tsx}',
      './src/lib/**/*.{ts,tsx}',
      // Same exclusions as the shared config.
      '!./src/lib/cardContentFormatter.ts',
      '!./src/lib/csv.ts',
    ],
  },
};
