import { randomBytes } from "node:crypto";
import argon2 from "argon2";
import type { UserRepository } from "./users.js";

const decoyHash = argon2.hash(randomBytes(32));

export async function login(users: UserRepository, email: string, password: string): Promise<string | null> {
  const user = await users.findCredentials(email.toLowerCase());
  const valid = await argon2.verify(user?.passwordHash ?? (await decoyHash), password);
  return valid && user ? user.id : null;
}
