import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

// This is only used to make unknown-user login attempts pay the same password
// verification cost as known users. It is not an account credential.
const DUMMY_PASSWORD_HASH = `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(SCRYPT_KEY_LENGTH).toString('base64')}`;

export const hashPassword = async (password) => {
  const salt = randomBytes(16);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });

  return `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString('base64')}$${Buffer.from(derivedKey).toString('base64')}`;
};

export const verifyPassword = async (password, encodedHash) => {
  try {
    const [algorithm, parameters, encodedSalt, encodedKey] = encodedHash.split('$');
    if (algorithm !== 'scrypt') {
      return false;
    }

    const options = Object.fromEntries(parameters.split(',').map((parameter) => parameter.split('=')));
    if (Number(options.N) !== SCRYPT_N || Number(options.r) !== SCRYPT_R || Number(options.p) !== SCRYPT_P) {
      return false;
    }
    const salt = Buffer.from(encodedSalt, 'base64');
    const expectedKey = Buffer.from(encodedKey, 'base64');
    if (!salt.length || expectedKey.length !== SCRYPT_KEY_LENGTH) {
      return false;
    }

    const actualKey = await scryptAsync(password, salt, expectedKey.length, {
      N: Number(options.N),
      r: Number(options.r),
      p: Number(options.p),
      maxmem: SCRYPT_MAXMEM,
    });

    return timingSafeEqual(Buffer.from(actualKey), expectedKey);
  } catch {
    return false;
  }
};

export const verifyPasswordOrDummy = (password, encodedHash) =>
  verifyPassword(password, encodedHash || DUMMY_PASSWORD_HASH);

export const generateVerificationCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const hashVerificationCode = ({ email, purpose, code, pepper }) =>
  createHmac('sha256', pepper).update(`${purpose}:${email}:${code}`).digest('hex');

export const createAccessToken = () => randomBytes(32).toString('base64url');

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export const safeEqualStrings = (left, right) => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};
