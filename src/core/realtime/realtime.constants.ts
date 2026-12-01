export type RealtimeEvent = 'notifications.changed' | 'approvals.changed' | 'announcements.changed' | 'data.changed';

export const RealtimeRooms = {
  user: (id: number) => `user:${id}`,
  company: (id: number) => `company:${id}`,
  companyAdmins: (id: number) => `company:${id}:admins`,
  platform: 'platform',
} as const;
