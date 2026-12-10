"use strict";

import * as React from "react";
import {WINDOW_ORDERS, WINDOW_ORDER_LABELS, WINDOW_ORDER_DIRECTIONS, WindowOrder} from "@helpers/windowOrder";

// The header's "Window order" menu: the orders the open windows can be
// listed in, and whether minimized windows get a section of their own. The
// same settings as the options' "Window order" rows.
//
// A click picks an order and leaves the menu open, so a second click on the
// same order flips its direction. The menu holds the focus while it is open:
// 1 to 6 pick an order and close it, M switches the minimized section, the
// arrow keys walk the rows, Enter and Space act as a click, Escape closes it.
// Its keys stop here, so a digit typed while it is open never lands in the
// search box, and one typed into the search box never reaches the menu.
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

	React.useEffect(() => {
		// the focus starts on the active order
		const active = menu.current?.querySelector<HTMLElement>("[aria-checked=true]");
		(active ?? menu.current)?.focus();
		// a click anywhere else closes the menu; its own button toggles it itself
		const outside = (e : MouseEvent) => {
			const target = e.target as Element | null;
			if (!target || menu.current?.contains(target) || target.closest(".icon.sort")) return;
			onClose(false);
		};
		document.addEventListener("mousedown", outside, true);
		return () => document.removeEventListener("mousedown", outside, true);
	}, []);

	const onKeyDown = (e : React.KeyboardEvent<HTMLDivElement>) => {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		// Tab leaves the menu, which closes it
		if (e.key === "Tab") {
			onClose(false);
			return;
		}
		// nothing typed here is the manager's: not a search, not a shortcut
		e.stopPropagation();
		if (e.key === "Escape") {
			// (and the browser does not close the popup)
			e.preventDefault();
			e.nativeEvent.stopPropagation();
			onClose(true);
			return;
		}
		const digit = /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
		if (digit >= 1 && digit <= WINDOW_ORDERS.length) {
			e.preventDefault();
			if (e.repeat) return;
			onPick(WINDOW_ORDERS[digit - 1]);
			onClose(true);
			return;
		}
		if (e.key === "m" || e.key === "M") {
			e.preventDefault();
			if (e.repeat) return;
			onSeparateMinimized(!separateMinimized);
			return;
		}
		if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
			e.preventDefault();
			const all = rows();
			if (all.length === 0) return;
			const at = all.indexOf(document.activeElement as HTMLElement);
			const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1
				: e.key === "ArrowDown" ? (at + 1) % all.length : (at <= 0 ? all.length : at) - 1;
			all[next].focus();
			return;
		}
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			if (e.repeat) return;
			const row = document.activeElement as HTMLElement | null;
			if (row && menu.current?.contains(row) && row !== menu.current) row.click();
		}
	};

	return (
		<div className="sort-menu" id="sort-menu" role="menu" aria-label="Window order" tabIndex={-1} ref={menu} onKeyDown={onKeyDown}>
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
