import HeaderUndoRedo from '../ViewerLayout/HeaderUndoRedo';
import HeaderPatientInfo from '../ViewerLayout/HeaderPatientInfo';

/**
 * The right side of the viewer header's menu bar, ahead of the settings menu.
 * The key is named for the area, not its contents: `items` is an ordered list
 * of components, so reordering the array reorders the header (patient info
 * ahead of undo/redo, say), adding to it adds a slot, and removing an entry
 * removes one.
 *
 * The slot is empty by default: the reader-facing header carries only the
 * settings menu, and the shortcuts that used to live here are still available
 * elsewhere — undo/redo keep their Ctrl+Z / Ctrl+Y hotkeys, and the patient
 * banner is drawn over the viewport by the cornerstone viewport overlays.
 *
 * The two components stay exported and documented so a site can put either of
 * them back with a one-line customization:
 *
 * ```js
 * window.config = {
 *   customizationService: {
 *     global: [{ 'ohif.headerRightSide': { items: { $set: [HeaderUndoRedo] } } }],
 *   },
 * };
 * ```
 *
 * `ViewerHeader` renders each entry as a component, so an item is a normal
 * component that may use hooks, and each gets its own separator. An item that
 * renders `null` collapses its slot and separator.
 */
export default {
  'ohif.headerRightSide': {
    items: [],
  },
};

export { HeaderUndoRedo, HeaderPatientInfo };
