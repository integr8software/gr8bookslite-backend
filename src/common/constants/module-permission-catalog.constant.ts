import { ActivePermissionActions } from './active-permission-actions.constant';

export type ModulePermissionCatalogAction = (typeof ActivePermissionActions)[number];

/**
 * Cash Advance Settings is a second permission row under the CA module. Its single
 * `update` action grants viewing, editing, and saving Cash Advance settings. It is
 * independent of `CA:*` and `MS:*` and grants no transaction access.
 */
export const CashAdvanceSettingsPermissionCode = 'CA_SETTINGS';

/** Cash Voucher Settings: one `update` action grants viewing and saving the Default Cash Account. */
export const CashVoucherSettingsPermissionCode = 'CV_SETTINGS';

/** Actions offered for permission rows that do not use the full transaction action set. */
export const ModulePermissionCatalogActions: Readonly<Record<string, readonly ModulePermissionCatalogAction[]>> = {
  [CashAdvanceSettingsPermissionCode]: ['update'],
  [CashVoucherSettingsPermissionCode]: ['update'],
  // Default Accounts (tax accounts included) has fixed roles: nothing to add, cancel or export (decision 2026-12-11).
  DFA: ['view', 'update'],
};

export function getModulePermissionCatalogActions(permissionCode: string): readonly ModulePermissionCatalogAction[] {
  return ModulePermissionCatalogActions[permissionCode] ?? ActivePermissionActions;
}

/**
 * A module's primary permission shares the module code. Additional permission rows
 * (such as `CA_SETTINGS`) must not stand in for it when deciding module navigation.
 */
export function getPrimaryModulePermission<TPermission extends { code: string }>(module: {
  code: string;
  permissions: TPermission[];
}): TPermission | undefined {
  return module.permissions.find((permission) => permission.code === module.code) ?? module.permissions[0];
}
