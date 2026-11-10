import AiRightPanelHeader from './panels/AiRightPanelHeader';

/**
 * Replaces the right side panel's icon row with the AI workspace's own header:
 * the chat and report-constructor tabs by name, and one menu holding the
 * segmentation and measurement tabs.
 *
 * Only the right side is overridden — the left panel keeps the built-in icon
 * strip, and so does any mode that does not include this extension.
 */
export const aiPanelHeaderCustomization = {
  'ohif.sidePanelHeader': {
    right: AiRightPanelHeader,
  },
};

export default function getCustomizationModule() {
  return [
    {
      name: 'default',
      value: aiPanelHeaderCustomization,
    },
  ];
}
