import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { env } from "../config/env.js";

export const hashPassword = (plain) => bcrypt.hash(plain, env.bcryptRounds);

export const comparePassword = (plain, hash) => bcrypt.compare(plain, hash);

/**
 * A password hash that no input can ever match.
 *
 * For an account created on someone's behalf in bulk — a guardian off a
 * spreadsheet — where no password is chosen, shown or sent. The holder gets
 * in through "Forgot your password?" and nowhere else.
 *
 * bcrypt is deliberately slow: at the configured cost a single hash is about
 * a third of a second, so hashing a throwaway secret per row would have put
 * a 2000-row import past ten minutes for passwords nobody would ever type.
 * This writes no hash at all. The `!` prefix cannot begin a bcrypt digest,
 * so `comparePassword` returns false without a thought, and the random tail
 * keeps two such rows from looking alike in the table.
 */
export const unusablePassword = () =>
  `!no-password-set:${crypto.randomBytes(16).toString("hex")}`;
