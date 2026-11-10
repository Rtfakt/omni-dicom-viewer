export const SWITCHABLE_MODE_ROUTES = ['viewer', 'mammo', 'cbct', 'xray'] as const;

export type SwitchableModeRoute = (typeof SWITCHABLE_MODE_ROUTES)[number];

const FALLBACK_LABEL_KEYS: Record<SwitchableModeRoute, string> = {
  viewer: 'Classic',
  mammo: 'Mammography',
  cbct: 'CBCT',
  xray: 'XRay',
};

const DROPPED_QUERY_KEYS = new Set(['hangingprotocolid', 'stageid']);

export function isSwitchableModeRoute(value: string): value is SwitchableModeRoute {
  return (SWITCHABLE_MODE_ROUTES as readonly string[]).includes(value);
}

export function getCurrentModeRoute(pathname: string): string {
  return pathname.split('/').filter(Boolean)[0] || 'viewer';
}

export function getDataSourceFromPath(pathname: string): string {
  return pathname.split('/').filter(Boolean)[1] || 'dicomlocal';
}

export function getModeFallbackLabelKey(routeName: string): string {
  return isSwitchableModeRoute(routeName) ? FALLBACK_LABEL_KEYS[routeName] : routeName;
}

export function buildModeSwitchLocation(
  pathname: string,
  search: string,
  routeName: string
): { pathname: string; search: string } {
  const dataSource = getDataSourceFromPath(pathname);
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  for (const key of Array.from(query.keys())) {
    if (DROPPED_QUERY_KEYS.has(key.toLowerCase())) {
      query.delete(key);
    }
  }

  const nextSearch = query.toString();
  return {
    pathname: `/${routeName}/${dataSource}`,
    search: nextSearch ? `?${nextSearch}` : '',
  };
}
