/**
 * Password hashing with scrypt from Node's standard library.
 *
 * Passwords are hashed rather than encrypted: there is no key that turns a
 * stored value back into the password.
 *
 * Stored format: scrypt$<N>$<r>$<p>$<salt>$<hash> (salt and hash in base64).
 * The cost settings travel with each hash, so they can be raised later without
 * breaking existing accounts.
 */
import { BinaryLike, ScryptOptions, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// OWASP's minimum recommendation for scrypt at p=1.
const N = 2 ** 17;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;

const HASH_PATTERN = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/;

function derive(password: BinaryLike, salt: BinaryLike, length: number, options: ScryptOptions) {
  return new Promise<Buffer>((resolve, reject) => {
    // Node's default memory limit is too low for N = 2^17.
    const maxmem = 256 * (options.N ?? N) * (options.r ?? R);
    scrypt(password, salt, length, { ...options, maxmem }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export function isPasswordHash(value: string): boolean {
  return HASH_PATTERN.test(value);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, KEY_LENGTH, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), hash.toString('base64')].join('$');
}

/** False for a wrong password, and for a stored value that isn't a hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = HASH_PATTERN.exec(stored);
  if (!match) return false;

  const [, n, r, p, salt, hash] = match;
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(actual, expected);
}
