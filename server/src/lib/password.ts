import bcrypt from 'bcryptjs';

const COST = 12;
// Valid bcrypt hash of a random string, used to equalise timing when the email is unknown.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', COST);

export const hashPassword = (plain: string) => bcrypt.hash(plain, COST);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);
export const burnPasswordCheck = (plain: string) => bcrypt.compare(plain, DUMMY_HASH);
