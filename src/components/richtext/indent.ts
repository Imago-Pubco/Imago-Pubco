/**
 * Tab / Shift+Tab in the rich text editor:
 *   in a table      → next / previous cell (handled by the table extension)
 *   in a list       → nest / un-nest the item
 *   anywhere else   → indent / outdent the paragraph or heading (stored as margin-left, in steps of 2em, 8 max)
 * Tab never leaves the editor.
 */
import { Extension, type Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';

const MAX = 8;
const TYPES = ['paragraph', 'heading'];

function changeIndent(editor: Editor, by: number): boolean {
  return editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const { from, to } = state.selection;
      let changed = false;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!TYPES.includes(node.type.name)) return true;
        const cur = Number(node.attrs.indent) || 0;
        const next = Math.max(0, Math.min(MAX, cur + by));
        if (next !== cur) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
          changed = true;
        }
        return false;
      });
      return changed || true;
    })
    .run();
}

const LISTS = ['bulletList', 'orderedList', 'taskList'];

/**
 * Tab on the FIRST item of a list that directly follows another list (e.g. bullets typed under a numbered
 * heading, which the editor keeps as two separate lists): sinkListItem has no item above to nest under, so
 * move the item into the last item of the list above, as (or at the end of) a sub-list of its own kind.
 */
function nestUnderPreviousList(editor: Editor, itemType: string): boolean {
  const { state } = editor;
  const $from = state.selection.$from;
  let d = $from.depth;
  while (d > 0 && $from.node(d).type.name !== itemType) d--;
  if (d < 2) return false;
  const listDepth = d - 1;
  const list = $from.node(listDepth);
  if ($from.index(listDepth) !== 0) return false;
  const parentIndex = $from.index(listDepth - 1);
  if (parentIndex === 0) return false;
  const prev = $from.node(listDepth - 1).child(parentIndex - 1);
  if (!LISTS.includes(prev.type.name) || !prev.lastChild) return false;

  const listPos = $from.before(listDepth);
  const item = list.child(0);
  const offset = $from.pos - (listPos + 1);
  const tr = state.tr;
  // Remove the item (or the whole list when it is its only item); everything removed lies after the insertion point.
  if (list.childCount === 1) tr.delete(listPos, listPos + list.nodeSize);
  else tr.delete(listPos + 1, listPos + 1 + item.nodeSize);
  const lastItem = prev.lastChild;
  let itemStart: number;
  if (lastItem.lastChild && lastItem.lastChild.type === list.type) {
    itemStart = listPos - 3; // end of the sub-list already under the item above
    tr.insert(itemStart, item);
  } else {
    const at = listPos - 2; // end of the item above
    tr.insert(at, list.type.create(list.type.name === 'orderedList' ? null : list.attrs, item));
    itemStart = at + 1;
  }
  tr.setSelection(TextSelection.create(tr.doc, itemStart + offset));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** Indent and outdent commands for the toolbar (same rules as Tab / Shift+Tab). */
export function indent(editor: Editor): boolean {
  if (editor.isActive('table')) return editor.commands.goToNextCell();
  if (editor.isActive('taskItem')) return editor.commands.sinkListItem('taskItem') || nestUnderPreviousList(editor, 'taskItem') || true;
  if (editor.isActive('listItem')) return editor.commands.sinkListItem('listItem') || nestUnderPreviousList(editor, 'listItem') || true;
  return changeIndent(editor, 1);
}

export function outdent(editor: Editor): boolean {
  if (editor.isActive('table')) return editor.commands.goToPreviousCell();
  if (editor.isActive('taskItem')) return editor.commands.liftListItem('taskItem') || true;
  if (editor.isActive('listItem')) return editor.commands.liftListItem('listItem') || true;
  return changeIndent(editor, -1);
}

export const Indent = Extension.create({
  name: 'indent',
  // Before the list and table shortcuts, so the rules above decide.
  priority: 1000,

  addGlobalAttributes() {
    return [
      {
        types: TYPES,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el) => {
              const m = /margin-left:\s*(\d+(?:\.\d+)?)em/i.exec(el.getAttribute('style') ?? '');
              return m ? Math.max(0, Math.min(MAX, Math.round(Number(m[1]) / 2))) : 0;
            },
            renderHTML: (attrs) => (attrs.indent ? { style: `margin-left: ${Number(attrs.indent) * 2}em` } : {}),
          },
        },
      },
    ];
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => indent(this.editor),
      'Shift-Tab': () => outdent(this.editor),
    };
  },
});
