import { ActivePermissionActions } from './active-permission-actions.constant';

export type ModulePermissionCatalogAction = (typeof ActivePermissionActions)[number];

export const CashAdvanceSettingsPermissionCode = 'CA_SETTINGS';

export const ModulePermissionCatalogActions: Readonly<Record<string, readonly ModulePermissionCatalogAction[]>> = {
  [CashAdvanceSettingsPermissionCode]: ['update'],
  DFA: ['view', 'update'],
};

export function getModulePermissionCatalogActions(permissionCode: string): readonly ModulePermissionCatalogAction[] {
  return ModulePermissionCatalogActions[permissionCode] ?? ActivePermissionActions;
}

export function getPrimaryModulePermission<TPermission extends { code: string }>(module: {
  code: string;
  permissions: TPermission[];
}): TPermission | undefined {
  return module.permissions.find((permission) => permission.code === module.code) ?? module.permissions[0];
}
