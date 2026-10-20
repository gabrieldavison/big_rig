import { useSyncExternalStore } from 'react';

import type { EditorState, EditorStore } from './editorState';

export function useEditorStore(store: EditorStore): EditorState {
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getState(),
    () => store.getState(),
  );
}
