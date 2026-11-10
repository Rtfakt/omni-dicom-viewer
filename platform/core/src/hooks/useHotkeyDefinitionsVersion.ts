import { useEffect, useState } from 'react';
import { useSystem } from '../contextProviders/SystemProvider';

/**
 * Bumps whenever HotkeysManager replaces the active bindings, so toolbar
 * tooltips can re-read `hotkeyDefinitions` instead of a copied key string.
 */
export function useHotkeyDefinitionsVersion(): number {
  const { hotkeysManager } = useSystem();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const eventName = hotkeysManager?.EVENTS?.HOTKEYS_CHANGED;
    if (!hotkeysManager?.subscribe || !eventName) {
      return undefined;
    }

    const subscription = hotkeysManager.subscribe(eventName, () => {
      setVersion(current => current + 1);
    });

    return () => subscription.unsubscribe();
  }, [hotkeysManager]);

  return version;
}
