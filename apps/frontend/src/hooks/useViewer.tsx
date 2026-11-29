import type { Viewer } from '@/utils/adminAccess';
import { createContext, useContext } from 'react';

export const ViewerContext = createContext<Viewer | null>(null);
export const useViewer = () => useContext(ViewerContext);
