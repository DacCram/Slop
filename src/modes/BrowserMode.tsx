import type { Deck } from '../types';
import { useStore } from '../store/StoreContext';
import { DeckEditorView } from './DeckEditorView';

interface BrowserModeProps {
  deck: Deck;
  onOpenSettings?: () => void;
  onDone?: () => void;
  initialFocusCardId?: string | null;
}

export function BrowserMode({ deck, onDone, initialFocusCardId }: BrowserModeProps) {
  const store = useStore();

  return (
    <DeckEditorView
      deck={deck}
      folders={store.folders}
      onDone={onDone ?? (() => window.history.back())}
      initialFocusCardId={initialFocusCardId}
    />
  );
}
