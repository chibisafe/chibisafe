import type { AdminSection } from '@/utils/adminSettings';
import { atom } from 'jotai';

// Dialog interactions must not wait for route loaders or identity requests.
export const adminSettingsSectionAtom = atom<AdminSection | null>(null);
