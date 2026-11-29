import { atomWithStorage } from 'jotai/utils';

export const isUltrawideModeAtom = atomWithStorage('isUltrawideMode', false);

export const showFileDetailsAtom = atomWithStorage('showFileDetails', false);

export const blurNSFWThumbnailsAtom = atomWithStorage('blurNSFWThumbnails', true);

export const showDisabledAccountsAtom = atomWithStorage('showDisabledAccounts', false);
