import { hash, verify } from '@node-rs/bcrypt';

const BCRYPT_ROUNDS = 12;

export const hashPassword = async (password: string) => hash(password, { cost: BCRYPT_ROUNDS });

export const verifyPassword = async (password: string, hashedPassword: string) => verify(password, hashedPassword);
