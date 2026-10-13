import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileUp, Sparkles } from 'lucide-react';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/**
 * Global drag & drop listener: hovering a CSV file over the window renders
 * a frosted backdrop with glowing dashed borders and instant Gemini CSV import handling.
 */
export function DropOverlay({ onFile }: { onFile: (file: File) => void }) {
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  const cb = useRef(onFile);
  cb.current = onFile;

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setActive(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) cb.current(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 p-6 backdrop-blur-xl dark:bg-black/80"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="flex h-full max-h-[34rem] w-full max-w-3xl flex-col items-center justify-center gap-6 rounded-[2.5rem] border-2 border-dashed border-[var(--accent-primary)] bg-[var(--bg-surface)]/95 p-8 text-center text-[var(--text-primary)] shadow-[0_0_80px_var(--accent-glow)] backdrop-blur-md"
            initial={{ scale: 0.94 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <motion.div
              className="flex h-24 w-24 items-center justify-center rounded-3xl bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-2xl shadow-[var(--accent-glow)]"
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
            >
              <FileUp className="h-11 w-11" />
            </motion.div>
            <div>
              <p className="text-3xl font-extrabold tracking-tight sm:text-4xl text-[var(--text-primary)]">
                Drop your flashcard CSV here
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-muted)] sm:text-base">
                Optimized for Gemini Notebook 2-column exports (Front, Back). RFC 4180 multiline answers & quotes parsed seamlessly.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-subtle)] px-3.5 py-1 text-xs font-semibold text-[var(--accent-primary)]">
              <Sparkles className="h-3.5 w-3.5" /> Instant preview · Auto-named deck
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
