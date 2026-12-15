import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const SCRYPT_ALGORITHM = "scrypt";
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_LENGTH = 64;
const HEX_REGEX = /^[0-9a-f]+$/i;

function deriveScryptKey(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, saltHex, DERIVED_KEY_LENGTH, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Hashes a plaintext password using Node.js `crypto.scrypt` with a 16-byte random salt.
 * Output format: `scrypt$<saltHex>$<derivedKeyHex>`, compatible with seeded accounts.
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password must be a non-empty string.");
  }

  const saltHex = randomBytes(SALT_BYTE_LENGTH).toString("hex");
  const derivedKey = await deriveScryptKey(password, saltHex);

  return `${SCRYPT_ALGORITHM}$${saltHex}$${derivedKey.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt$<saltHex>$<hashHex>` digest
 * using constant-time comparison (`crypto.timingSafeEqual`).
 */
export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  if (
    typeof password !== "string" ||
    password.length === 0 ||
    typeof storedHash !== "string" ||
    storedHash.length === 0
  ) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 3) {
    return false;
  }

  const [algorithm, saltHex, expectedHex] = parts;
  if (
    algorithm !== SCRYPT_ALGORITHM ||
    !saltHex ||
    !expectedHex ||
    saltHex.length !== SALT_BYTE_LENGTH * 2 ||
    expectedHex.length !== DERIVED_KEY_LENGTH * 2 ||
    !HEX_REGEX.test(saltHex) ||
    !HEX_REGEX.test(expectedHex)
  ) {
    return false;
  }

  const expectedBuffer = Buffer.from(expectedHex, "hex");
  if (expectedBuffer.length !== DERIVED_KEY_LENGTH) {
    return false;
  }

  try {
    const derivedKey = await deriveScryptKey(password, saltHex);
    if (derivedKey.length !== expectedBuffer.length) {
      return false;
    }
    return timingSafeEqual(derivedKey, expectedBuffer);
  } catch {
    return false;
  }
}
