"use strict";

import * as React from "react";
import {WINDOW_ORDERS, WINDOW_ORDER_LABELS, WINDOW_ORDER_DIRECTIONS, WindowOrder} from "@helpers/windowOrder";
import {sortMenuKey, menuRowAfter} from "../sortMenuKeys";

// The header's "Window order" menu: the orders the open windows can be
// listed in, and whether minimized windows get a section of their own. The
// same settings as the options' "Window order" rows.
//
// A click picks an order and leaves the menu open, so a second click on the
// same order flips its direction. The menu holds the focus while it is open:
// 1 to 6 pick an order and close it, M switches the minimized section, the
// arrow keys walk the rows, Enter and Space act as a click, Escape closes it.
// Its keys stop here (../sortMenuKeys.ts), so a digit typed while it is open
// never lands in the search box, no shortcut of the list acts on the selected
// tabs, and a digit typed into the search box never reaches the menu.
export function SortMenu({ order, reverse, separateMinimized, onPick, onSeparateMinimized, onClose } : {
	order : WindowOrder,
	reverse : boolean,
	separateMinimized : boolean,
	onPick : (order : WindowOrder) => void,
	onSeparateMinimized : (on : boolean) => void,
	// `refocus`: the keyboard closed it, the focus goes back to its button
	onClose : (refocus : boolean) => void
}) {
	const menu = React.useRef<HTMLDivElement>(null);

	const rows = () => Array.from(menu.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []);
	// what the key listener below acts on: the props of the latest render
	const now = React.useRef({ separateMinimized, onPick, onSeparateMinimized, onClose });
	now.current = { separateMinimized, onPick, onSeparateMinimized, onClose };

	React.useEffect(() => {
		const el = menu.current;
		// the focus starts on the active order
		const active = el?.querySelector<HTMLElement>("[aria-checked=true]");
		(active ?? el)?.focus();
		// a click anywhere else closes the menu; its own button toggles it itself
		const outside = (e : MouseEvent) => {
			const target = e.target as Element | null;
			if (!target || el?.contains(target) || target.closest(".icon.sort")) return;
			now.current.onClose(false);
		};
		// The keys (../sortMenuKeys.ts), on the menu's own element and not as a
		// React handler: the tab cards listen for keys on #root itself
		// (statsHover.ts), and a React handler runs only after that listener
		// (React listens above #root). From here a stopped key reaches neither.
		const onKey = (e : KeyboardEvent) => {
			const { action, stop, prevent } = sortMenuKey(e, WINDOW_ORDERS.length);
			if (stop) e.stopPropagation();
			if (prevent) e.preventDefault();
			const p = now.current;
			if (action.kind === "leave") p.onClose(false);
			else if (action.kind === "close") p.onClose(true);
			else if (action.kind === "pick") {
				p.onPick(WINDOW_ORDERS[action.index]);
				p.onClose(true);
			} else if (action.kind === "minimized") p.onSeparateMinimized(!p.separateMinimized);
			else if (action.kind === "move") {
				const all = rows();
				const next = menuRowAfter(all.indexOf(document.activeElement as HTMLElement), all.length, action.to);
				if (next >= 0) all[next].focus();
			} else if (action.kind === "activate") {
				const row = document.activeElement as HTMLElement | null;
				if (row && el?.contains(row) && row !== el) row.click();
			}
		};
		document.addEventListener("mousedown", outside, true);
		el?.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", outside, true);
			el?.removeEventListener("keydown", onKey);
		};
	}, []);

	return (
		<div className="sort-menu" id="sort-menu" role="menu" aria-label="Window order" tabIndex={-1} ref={menu}>
			<div className="sort-menu-head" aria-hidden="true">Window order</div>
			{WINDOW_ORDERS.map((o, i) => {
				const active = o === order;
				return (
					<div
						key={o}
						className={"sort-menu-row" + (active ? " active" : "")}
						role="menuitemradio"
						aria-checked={active}
						tabIndex={-1}
						onClick={() => onPick(o)}
					>
						<span className="sort-menu-mark" aria-hidden="true" />
						<span className="sort-menu-text">
							<span className="sort-menu-label">{WINDOW_ORDER_LABELS[o]}</span>
							{active && <span className="sort-menu-direction">{WINDOW_ORDER_DIRECTIONS[o][reverse ? 1 : 0]}</span>}
						</span>
						<kbd aria-hidden="true">{i + 1}</kbd>
					</div>
				);
			})}
			<div className="sort-menu-line" role="separator" />
			<div
				className={"sort-menu-row sort-menu-check" + (separateMinimized ? " checked" : "")}
				role="menuitemcheckbox"
				aria-checked={separateMinimized}
				tabIndex={-1}
				onClick={() => onSeparateMinimized(!separateMinimized)}
			>
				<span className="sort-menu-box" aria-hidden="true" />
				<span className="sort-menu-label">Separate minimized windows</span>
				<kbd aria-hidden="true">M</kbd>
			</div>
			<div className="sort-menu-line" role="separator" />
			<div className="sort-menu-hint">Pick the active order again to reverse it</div>
		</div>
	);
}
