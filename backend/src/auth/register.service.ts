import argon2 from "argon2";
import type { PublicUser, UserRepository } from "./users.js";

export async function register(
  users: UserRepository,
  username: string,
  email: string,
  password: string,
): Promise<PublicUser> {
  const passwordHash = await argon2.hash(password);
  return users.create({ username, email: email.toLowerCase(), passwordHash });
}
