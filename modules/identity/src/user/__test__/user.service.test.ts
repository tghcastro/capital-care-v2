import { describe, expect, it } from 'vitest';
import { maskEmail } from '../user.audit.js';
import { addUser, identityHarness } from './mocks/identity.fakes.js';

// Unit: UserService over in-memory stores, a fixed clock and a captured audit logger.
const PASSWORD = 'correct-horse-1';
const EMAIL = 'user1@capital-care.test';

function rejection(promise: Promise<unknown>): Promise<{ statusCode?: number; message?: string }> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (err: { statusCode?: number; message?: string }) => err,
  );
}

describe('Identity', () => {
  it('BA2 a successful sign-in records the time of the sign-in', async () => {
    const { users, clock, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    clock.time = Date.parse('2026-12-02T08:30:00Z');

    await service.signIn({ email: EMAIL, password: PASSWORD });

    expect(users.findById('u1')?.lastLoginAt).toBe(Date.parse('2026-12-02T08:30:00Z'));
  });

  it('BA3 a deleted user cannot sign in and gets no session', async () => {
    const { users, sessions, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD, status: 'deleted' });

    const err = await rejection(service.signIn({ email: EMAIL, password: PASSWORD }));

    expect(err.statusCode).toBe(401);
    expect(err.message).toBe('Invalid email or password');
    expect(sessions.rows.size).toBe(0);
    expect(users.findById('u1')?.lastLoginAt).toBeNull();
  });

  it('BA13 refresh moves the deadline to now plus the idle lifetime', async () => {
    const { users, sessions, clock, service } = identityHarness({ idleTtlSeconds: 3600 });
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const first = await service.signIn({ email: EMAIL, password: PASSWORD });
    const [session] = [...sessions.rows.values()];
    expect(session?.expiresAt).toBe(clock.time + 3600 * 1000);

    clock.advanceSeconds(1200);
    const second = await service.refresh(first.refreshToken);

    const [after] = [...sessions.rows.values()];
    expect(after?.expiresAt).toBe(clock.time + 3600 * 1000);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.accessToken).toBe('token-for-u1');
    expect(second.expiresIn).toBe(900);
    await expect(service.refresh(first.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('BA14 the session expires after the idle lifetime without a refresh', async () => {
    const { users, clock, service } = identityHarness({ idleTtlSeconds: 60 });
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const grant = await service.signIn({ email: EMAIL, password: PASSWORD });

    clock.advanceSeconds(59);
    const renewed = await service.refresh(grant.refreshToken);
    clock.advanceSeconds(61);

    await expect(service.refresh(renewed.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
      message: 'Authentication required',
    });
  });

  it('BA14 the session ends exactly at its deadline', async () => {
    const { users, clock, service } = identityHarness({ idleTtlSeconds: 60 });
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const grant = await service.signIn({ email: EMAIL, password: PASSWORD });

    clock.advanceSeconds(60);

    await expect(service.refresh(grant.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('BA20 the new password must be 12 to 128 characters', async () => {
    const outcomes: Record<number, number> = {};
    for (const length of [11, 12, 128, 129]) {
      const { users, service } = identityHarness();
      addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
      const newPassword = 'n'.repeat(length);
      outcomes[length] = await service
        .changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: PASSWORD, newPassword })
        .then(
          () => 204,
          (err: { statusCode: number; message: string }) => {
            expect(err.message).toBe('Password must be 12 to 128 characters');
            return err.statusCode;
          },
        );
      if (outcomes[length] === 204) expect(users.findById('u1')?.passwordHash).toBe(`hashed:${newPassword}`);
      else expect(users.findById('u1')?.passwordHash).toBe(`hashed:${PASSWORD}`);
    }
    expect(outcomes).toEqual({ 11: 400, 12: 204, 128: 204, 129: 400 });
  });

  it('BA20 the new password must differ from the current one', async () => {
    const { users, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });

    const err = await rejection(
      service.changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: PASSWORD, newPassword: PASSWORD }),
    );

    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('New password must be different from the current one');
  });

  it('BA23 a successful sign-in writes one audit line with the masked email', async () => {
    const { users, logger, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });

    await service.signIn({ email: EMAIL, password: PASSWORD });

    expect(logger.records).toEqual([
      { event: 'auth.sign_in', outcome: 'success', userId: 'u1', email: 'u***1@capital-care.test' },
    ]);
  });

  it('BA23 the email mask keeps the first and last character of the local part', () => {
    expect(maskEmail('user1@capital-care.test')).toBe('u***1@capital-care.test');
    expect(maskEmail('ab@x.io')).toBe('a***@x.io');
    expect(maskEmail('a@x.io')).toBe('a***@x.io');
    expect(maskEmail('abc@x.io')).toBe('a***c@x.io');
  });

  it('BA24 a failed sign-in writes one audit line with its reason', async () => {
    const { users, logger, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    addUser(users, { id: 'u2', email: 'user2@capital-care.test', password: PASSWORD, status: 'deleted' });

    await rejection(service.signIn({ email: 'nobody@capital-care.test', password: PASSWORD }));
    await rejection(service.signIn({ email: EMAIL, password: 'wrong-password-1' }));
    await rejection(service.signIn({ email: 'user2@capital-care.test', password: PASSWORD }));

    expect(logger.records).toEqual([
      { event: 'auth.sign_in', outcome: 'failure', reason: 'unknown_email', email: 'n***y@capital-care.test' },
      { event: 'auth.sign_in', outcome: 'failure', reason: 'wrong_password', userId: 'u1', email: 'u***1@capital-care.test' },
      { event: 'auth.sign_in', outcome: 'failure', reason: 'user_deleted', userId: 'u2', email: 'u***2@capital-care.test' },
    ]);
  });

  it('BA25 sign-out and password change write one audit line each', async () => {
    const { users, logger, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const grant = await service.signIn({ email: EMAIL, password: PASSWORD });
    logger.records.length = 0;

    service.signOut(grant.refreshToken);
    service.signOut(undefined);
    await rejection(
      service.changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: 'wrong-password-1', newPassword: 'n'.repeat(12) }),
    );
    await rejection(
      service.changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: PASSWORD, newPassword: 'short' }),
    );
    await service.changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: PASSWORD, newPassword: 'n'.repeat(12) });

    const masked = 'u***1@capital-care.test';
    expect(logger.records).toEqual([
      { event: 'auth.sign_out', outcome: 'success', userId: 'u1', email: masked },
      { event: 'auth.sign_out', outcome: 'failure', reason: 'no_session' },
      { event: 'auth.password_change', outcome: 'failure', reason: 'wrong_current_password', userId: 'u1', email: masked },
      { event: 'auth.password_change', outcome: 'failure', reason: 'invalid_new_password', userId: 'u1', email: masked },
      { event: 'auth.password_change', outcome: 'success', userId: 'u1', email: masked },
    ]);
  });

  it('a password change keeps the session it came from and ends the others', async () => {
    const { users, sessions, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const a = await service.signIn({ email: EMAIL, password: PASSWORD });
    const b = await service.signIn({ email: EMAIL, password: PASSWORD });

    await service.changePassword({ userId: 'u1', refreshToken: a.refreshToken, currentPassword: PASSWORD, newPassword: 'n'.repeat(12) });

    await expect(service.refresh(a.refreshToken)).resolves.toMatchObject({ user: { id: 'u1' } });
    await expect(service.refresh(b.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    expect([...sessions.rows.values()].filter((s) => s.revokedAt !== null)).toHaveLength(1);
  });

  it('a session cookie of another user does not survive that user changing nothing', async () => {
    const { users, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    addUser(users, { id: 'u2', email: 'user2@capital-care.test', password: PASSWORD });
    const other = await service.signIn({ email: 'user2@capital-care.test', password: PASSWORD });

    // u1 changes their password while presenting u2's cookie: u2's session is not u1's to keep or end.
    await service.changePassword({ userId: 'u1', refreshToken: other.refreshToken, currentPassword: PASSWORD, newPassword: 'n'.repeat(12) });

    await expect(service.refresh(other.refreshToken)).resolves.toMatchObject({ user: { id: 'u2' } });
  });

  it('the seed helper creates a missing user and skips an existing one', async () => {
    const { users, service } = identityHarness();
    expect(await service.createUserIfMissing({ email: ' New@X.io ', name: 'N', password: PASSWORD })).toBe('created');
    expect(await service.createUserIfMissing({ email: 'new@x.io', name: 'N', password: 'other-password-1' })).toBe('skipped');
    expect(users.findByEmail('new@x.io')?.passwordHash).toBe(`hashed:${PASSWORD}`);
  });

  it('a revoked session or a deleted user cannot refresh', async () => {
    const { users, service } = identityHarness();
    addUser(users, { id: 'u1', email: EMAIL, password: PASSWORD });
    const grant = await service.signIn({ email: EMAIL, password: PASSWORD });
    const second = await service.signIn({ email: EMAIL, password: PASSWORD });
    service.signOut(grant.refreshToken);
    await expect(service.refresh(grant.refreshToken)).rejects.toMatchObject({ statusCode: 401 });

    const stored = users.findById('u1');
    if (stored) users.rows.set('u1', { ...stored, status: 'deleted' });
    await expect(service.refresh(second.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.refresh(undefined)).rejects.toMatchObject({ statusCode: 401 });
    await expect(
      service.changePassword({ userId: 'u1', refreshToken: undefined, currentPassword: PASSWORD, newPassword: 'n'.repeat(12) }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
