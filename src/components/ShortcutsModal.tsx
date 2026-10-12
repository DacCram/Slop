import { Keyboard } from 'lucide-react';
import { Modal } from './Modal';

const GROUPS: { title: string; items: [string[], string][] }[] = [
  {
    title: 'Review (SRS)',
    items: [
      [['Space'], 'Flip card (show / hide answer)'],
      [['Enter'], 'Show answer · then rate Good'],
      [['1'], 'Again'],
      [['2'], 'Hard'],
      [['3'], 'Good'],
      [['4'], 'Easy'],
      [['U', 'Ctrl Z'], 'Undo last rating'],
      [['E'], 'Edit current card'],
      [['G'], 'Explain with Gemini'],
    ],
  },
  {
    title: 'Flashcards',
    items: [
      [['Space'], 'Flip card (show / hide answer)'],
      [['←', '→'], 'Previous / next card'],
      [['S'], 'Star / unstar card'],
      [['T'], 'Read aloud (text-to-speech)'],
      [['G'], 'Explain with Gemini'],
      [['R'], 'Toggle shuffle'],
    ],
  },
  {
    title: 'Anywhere',
    items: [
      [['⌘K', 'Ctrl K'], 'Command palette · search & actions'],
      [['?'], 'Show this help'],
      [['I'], 'Import deck'],
      [['Esc'], 'Close dialog'],
    ],
  },
];

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} icon={<Keyboard className="h-5 w-5" />} title="Keyboard shortcuts" size="md">
      <div className="space-y-6">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">{g.title}</h3>
            <ul className="space-y-1.5">
              {g.items.map(([keys, label]) => (
                <li key={label} className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-slate-600 dark:text-slate-300">{label}</span>
                  <span className="flex gap-1">
                    {keys.map((k) => (
                      <kbd key={k} className="kbd">
                        {k}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}
