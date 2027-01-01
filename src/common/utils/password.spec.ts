import { hashPassword, isPasswordHash, verifyPassword } from './password';

describe('password hashing', () => {
  it('accepts only the original password', async () => {
    const hash = await hashPassword('correct horse');
    expect(isPasswordHash(hash)).toBe(true);
    expect(hash).not.toContain('correct horse');
    await expect(verifyPassword('correct horse', hash)).resolves.toBe(true);
    await expect(verifyPassword('correct horsf', hash)).resolves.toBe(false);
  });

  it('salts each hash', async () => {
    expect(await hashPassword('123456')).not.toBe(await hashPassword('123456'));
  });

  it('never matches a stored plain-text value', async () => {
    expect(isPasswordHash('123456')).toBe(false);
    await expect(verifyPassword('123456', '123456')).resolves.toBe(false);
  });
});
