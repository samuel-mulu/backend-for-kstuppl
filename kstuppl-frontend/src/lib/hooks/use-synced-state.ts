import { useState } from 'react';

/**
 * Local, editable state that resets whenever `source` changes identity (for example after the
 * server copy is refetched). The reset happens during render, as React recommends, instead of in
 * an effect that would render twice.
 */
export function useSyncedState<T>(source: T) {
  const [state, setState] = useState(source);
  const [prev, setPrev] = useState(source);
  if (prev !== source) {
    setPrev(source);
    setState(source);
  }
  return [state, setState] as const;
}
