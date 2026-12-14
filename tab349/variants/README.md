# Column drag: six ways it could look (TAB349, PR #367)

_Made by Claude (agent) for Markus. Not for merge._

The red dot is the mouse. Every clip does the same thing in a 1600 px tab: grab the first column's edge, drag left to narrow columns, drag right, come back a little, let go.

To try one yourself: check out the branch `claude/list-column-resize-variants`, build, open Tab Manager Plus in its own tab and add `?coldrag=follow` (or `snap`, `ease`, `ghost`, `magnet`, `notch`) to the address.

## A. Columns follow the mouse (what PR #367 has now)
The columns are exactly as wide as the mouse says. A gap opens at the right until one more column fits. Grey boxes show where the cards land. On release the columns ease out to fill the row.

![A](follow-tab.gif)

## B. Columns always fill the row, and jump (the first version)
Nothing happens until one more column fits, then everything jumps. Quick, but you called the jump confusing.

![B](snap-tab.gif)

## C. Columns always fill the row, the width eases
Like B, but the columns glide to their new width in 150 ms when the count changes.

![C](ease-tab.gif)

## D. Nothing moves, lines show the result
The cards stay still while you drag. Dashed lines and the label show the columns you will get. They change when you let go.

![D](ghost-tab.gif)

## E. New: A with magnets
Like A, but near a width where the columns exactly fill the row the edge pulls in and holds (the line gets thicker). Let go there and nothing moves any more: no gap, no ease at the end.

![E](magnet-tab.gif)

## F. New: A with magnets and marks
Like E, plus small numbered marks at the top: where to stop the edge for 6, 5, 4, 3 columns. You see the stops before you reach them.

![F](notch-tab.gif)

## In the 800 px popup: A and F

![A popup](follow-popup.gif)

![F popup](notch-popup.gif)

Full quality: [A](TAB349-follow-tab.mp4) · [B](TAB349-snap-tab.mp4) · [C](TAB349-ease-tab.mp4) · [D](TAB349-ghost-tab.mp4) · [E](TAB349-magnet-tab.mp4) · [F](TAB349-notch-tab.mp4)
