import { useCallback, useState } from 'react';

import {
  DEFAULT_WORKSPACE_VIEW,
  isWorkspaceViewId,
  type WorkspaceViewId,
} from './workspaceViews';

export function useWorkspaceView(initialView: WorkspaceViewId = DEFAULT_WORKSPACE_VIEW) {
  const [view, setViewState] = useState<WorkspaceViewId>(initialView);

  const setView = useCallback((nextView: string) => {
    if (!isWorkspaceViewId(nextView)) {
      return;
    }

    setViewState(nextView);
  }, []);

  return { view, setView };
}
