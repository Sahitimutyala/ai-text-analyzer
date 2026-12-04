// Password hashing with scrypt, built into Node.js (no extra library). SERVER ONLY.
//
// We never store the password itself. We store a HASH: a scrambled version
// that can't be turned back into the password. To check a login, we hash what
// the user typed in the same way and compare the two hashes.
//
// - The SALT is random bytes, different for every user, mixed into the hash.
//   Two users with the same password get completely different hashes, and
//   pre-computed "rainbow tables" of common passwords are useless.
// - scrypt is deliberately SLOW and memory-hungry, so an attacker who steals
//   the table can only try a few guesses per second, not billions.

import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 16384; // CPU/memory cost (2^14)
const R = 8; // block size
const P = 1; // parallelism
const KEY_LENGTH = 64; // bytes of output
const MAX_MEMORY = 64 * 1024 * 1024; // allow up to 64 MB while hashing

function scryptAsync(password: string, salt: Buffer, n: number, r: number, p: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, KEY_LENGTH, { N: n, r, p, maxmem: MAX_MEMORY }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

/** "my secret" → "scrypt$16384$8$1$<salt>$<hash>" (the settings are stored so they can change later). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

/** Does `password` match the stored hash? */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, n, r, p, saltB64, hashB64] = stored.split("$");
  if (algorithm !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(password, Buffer.from(saltB64, "base64"), +n, +r, +p);
  // timingSafeEqual takes the same time whether the first or the last byte
  // differs, so the response time leaks nothing about the hash.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// A real hash of a random password. When someone signs in with an email that
// doesn't exist, we still check against this, so a wrong email takes as long
// as a wrong password and an attacker can't discover which emails have accounts.
let dummyHash: Promise<string> | null = null;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}
