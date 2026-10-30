export const WORKSPACE_VIEW_IDS = {
  AI: 'ai',
  CONCLUSIONS: 'conclusions',
} as const;

export type WorkspaceViewId = (typeof WORKSPACE_VIEW_IDS)[keyof typeof WORKSPACE_VIEW_IDS];

export const DEFAULT_WORKSPACE_VIEW: WorkspaceViewId = WORKSPACE_VIEW_IDS.AI;

export const WORKSPACE_VIEWS = [
  {
    id: WORKSPACE_VIEW_IDS.AI,
    labelKey: 'AiButton',
  },
  {
    id: WORKSPACE_VIEW_IDS.CONCLUSIONS,
    labelKey: 'ConclusionsButton',
  },
] as const;

export function isWorkspaceViewId(value: string): value is WorkspaceViewId {
  return value === WORKSPACE_VIEW_IDS.AI || value === WORKSPACE_VIEW_IDS.CONCLUSIONS;
}
