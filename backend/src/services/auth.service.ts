import argon2 from "argon2";
import { randomUUID } from "node:crypto";

type User = {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
};

type PublicUser = Omit<User, "passwordHash">;

const users: User[] = [];

export class EmailAlreadyUsedError extends Error {}

export async function register(
  username: string,
  email: string,
  password: string,
): Promise<PublicUser> {

  const alreadyExists = users.some((user) => user.email === email);
  if (alreadyExists) {
    throw new EmailAlreadyUsedError();
  }

  const passwordHash = await argon2.hash(password);

  const user: User = {
    id: randomUUID(),
    username,
    email,
    passwordHash,
  };
  users.push(user);
  return { id: user.id, username: user.username, email: user.email };
}
