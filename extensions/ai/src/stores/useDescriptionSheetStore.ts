import { create } from 'zustand';

import { protocolToPlainText, type TextProtocol } from '../protocols/textProtocol';

export const DESCRIPTION_SHEET_COLLAPSED_HEIGHT = 28;
export const DESCRIPTION_SHEET_PEEK_HEIGHT = 120;
export const DESCRIPTION_SHEET_OPEN_HEIGHT = 220;

export type { TextProtocol };

type DescriptionSheetStore = {
  isActive: boolean;
  height: number;
  text: string;
  protocol: TextProtocol | null;
  setActive: (isActive: boolean) => void;
  setHeight: (height: number) => void;
  setText: (text: string) => void;
  setProtocol: (protocol: TextProtocol) => void;
  peek: () => void;
};

export const useDescriptionSheetStore = create<DescriptionSheetStore>(set => ({
  isActive: false,
  height: DESCRIPTION_SHEET_COLLAPSED_HEIGHT,
  text: '',
  protocol: null,
  setActive: isActive =>
    set(state => {
      if (state.isActive === isActive) {
        return state;
      }

      return {
        isActive,
        height: DESCRIPTION_SHEET_COLLAPSED_HEIGHT,
      };
    }),
  setHeight: height => set({ height }),
  setText: text => set({ text, protocol: null }),
  setProtocol: protocol => set({ protocol, text: protocolToPlainText(protocol) }),
  peek: () =>
    set(state => {
      if (state.height > DESCRIPTION_SHEET_COLLAPSED_HEIGHT) {
        return state;
      }

      return { height: DESCRIPTION_SHEET_PEEK_HEIGHT };
    }),
}));
