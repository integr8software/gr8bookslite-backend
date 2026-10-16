export type AuditUserLookupClient =
  | { auditUserNames(ids: Array<number | null | undefined>): Promise<Map<number, string>> }
  | {
      user: {
        findMany(args: { where: { id: { in: number[] } }; select: { id: true; name: true } }): Promise<Array<{ id: number; name: string }>>;
      };
    };
