import { createHash } from 'node:crypto';

export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');
