import { InternalServerErrorException, Logger, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthService } from '../../../../src/modules/auth/auth.service';
import { EmailStrategy } from '../../../../src/modules/auth/strategies/email.strategy';

type LoginRequest = Request<unknown, unknown, { email?: string }>;

const loginRequest = (email?: string) => ({ body: { email } }) as unknown as LoginRequest;

describe(EmailStrategy, () => {
  let strategy: EmailStrategy;
  let validateUser: ReturnType<typeof vi.fn<AuthService['validateUser']>>;

  beforeEach(() => {
    validateUser = vi.fn<AuthService['validateUser']>();
    strategy = new EmailStrategy({ validateUser } as unknown as AuthService);
  });

  it('returns the user the auth service validates', async () => {
    const user = { email: 'a@b.c' };
    validateUser.mockResolvedValue(user as never);

    await expect(strategy.validate(loginRequest('a@b.c'))).resolves.toBe(user);
    expect(validateUser).toHaveBeenCalledWith('a@b.c');
  });

  it.each([undefined, ''])('rejects a missing email (%j) without asking the auth service', async (email) => {
    await expect(strategy.validate(loginRequest(email))).rejects.toThrow(UnauthorizedException);
    expect(validateUser).not.toHaveBeenCalled();
  });

  it('rejects an email that matches no user', async () => {
    validateUser.mockResolvedValue(null as never);

    await expect(strategy.validate(loginRequest('nobody@b.c'))).rejects.toThrow(UnauthorizedException);
  });

  it.each([new Error('db down'), 'plain string failure'])(
    'logs unexpected failures (%s) and hides them behind a 500',
    async (failure) => {
      const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      validateUser.mockRejectedValue(failure);

      await expect(strategy.validate(loginRequest('a@b.c'))).rejects.toThrow(InternalServerErrorException);
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining('Error during validation'),
        failure instanceof Error ? failure.stack : undefined,
      );
      logError.mockRestore();
    },
  );
});
