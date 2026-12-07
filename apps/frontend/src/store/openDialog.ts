import { atom } from 'jotai';

export type DialogType =
	| 'purge-ip-files'
	| 'unban-ip'
	| 'delete-file'
	| 'moderate-file'
	| 'file-information'
	| 'file-qr';
export const openDialogAtom = atom<DialogType | null>(null);
