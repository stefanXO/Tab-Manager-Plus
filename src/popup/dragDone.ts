"use strict";

// Sent on the document when a drag that started in this page is over
// (TabManager.dragDone), also when the dragged tile left the page meanwhile
// and its dragend only reached the tile: what shows a drag in progress (the
// drop-target highlight of a card) ends on it.
export const DRAG_DONE = "tabmanager-drag-done";
