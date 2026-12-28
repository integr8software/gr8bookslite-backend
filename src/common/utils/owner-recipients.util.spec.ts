import { resolveOwnerRecipients } from './owner-recipients.util';

describe('resolveOwnerRecipients', () => {
  const owner = { id: 1, name: 'Olive', email: 'olive@example.com' };
  const admin = { id: 2, name: 'Ana', email: 'ana@example.com' };
  const other = { id: 3, name: 'Ben', email: 'ben@example.com' };

  it('sends to the owner and the acting admin', () => {
    expect(resolveOwnerRecipients({ owner, actor: admin })).toEqual([owner, admin]);
  });

  it('sends once when the owner is the actor, matching emails case-insensitively', () => {
    expect(resolveOwnerRecipients({ owner, actor: { ...owner, email: 'OLIVE@example.com' } })).toEqual([owner]);
  });

  it('never emails the person who triggered the event', () => {
    expect(resolveOwnerRecipients({ owner, actor: admin, excludeEmail: 'Ana@Example.com' })).toEqual([owner]);
  });

  it('uses the fallback only when neither the owner nor the actor is known', () => {
    expect(resolveOwnerRecipients({ owner: null, actor: null, fallback: [admin, other] })).toEqual([admin, other]);
    expect(resolveOwnerRecipients({ owner: null, actor: admin, fallback: [other] })).toEqual([admin]);
  });

  it('skips recipients without an email', () => {
    expect(resolveOwnerRecipients({ owner: { ...owner, email: '' }, actor: admin })).toEqual([admin]);
  });
});
