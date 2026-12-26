"use strict";

import * as React from "react";
import {createPortal} from "react-dom";
import {maybePluralize} from "@helpers/utils";
import {TabGroup, GroupColor, GROUP_COLORS, groupCss, updateGroup, groupInto, ungroupAll, newTabInGroup, deleteGroupHelp} from "@helpers/tabGroups";
import {sizeChanged} from "@helpers/popup_size";
import {nativeButtonKeyDown} from "../buttonKeys";

// The options of a browser tab group (TabGroupHeader.tsx, its "⋯" button):
// the name, the nine colours, "Add selected tabs", "New tab in group",
// "Move to new window", "Ungroup" and, apart from them, "Delete group".
//
// It is put in the page's body (a portal) at a fixed place under the label
// or header line, moved so it stays inside the popup: a window card never
// clips it. The name field has the focus; Enter or a click outside the menu
// keeps the typed name, Escape closes it without. A colour applies at once
// and the menu stays open. The other entries close it.
//
// React passes the menu's events up to the label it belongs to and on to
// the popup's own key handling (TabManager.checkKey) and the card's click:
// the menu stops every key, click and press at its edge.

interface IGroupMenu {
	group : TabGroup;
	// what it opens under: the label (tile views), its left edge on the
	// label's; or the ⋯ button (`right`, the list), its right edge on the button's
	anchor : HTMLElement;
	right? : boolean;
	// the ⋯ button that opened it
	opener : HTMLElement | null;
	// the tabs of the group's run, and the selected open tabs of the window outside the group
	tabIds : number[];
	// the group is every tab of its window: "Delete group" closes the window
	whole : boolean;
	addable : number[];
	// `refocus`: the keyboard closed it, the focus goes back to the ⋯ button
	onClose : (refocus : boolean) => void;
	// an action the browser refused
	onError : (what : string, err : unknown) => void;
	// "Move to new window" (the worker does it, TabManager.groupToNewWindow)
	onMoveWindow : () => void;
	// "Delete group" (TabManager.closeGroup, with an Undo)
	onDelete : () => void;
}

interface IGroupMenuState {
	name : string;
	// the colour just clicked, until the browser's own event brings it
	color? : GroupColor;
	left : number;
	top : number;
}

// space kept between the menu and the popup's edges
const EDGE = 6;

export class GroupMenu extends React.Component<IGroupMenu, IGroupMenuState> {
	private readonly ref = React.createRef<HTMLDivElement>();
	private readonly input = React.createRef<HTMLInputElement>();
	private closed = false;
	// the popup's size when the menu opened (resized)
	private size = { width: window.innerWidth, height: window.innerHeight };

	constructor(props : IGroupMenu) {
		super(props);
		this.state = { name: props.group.title, left: 0, top: 0 };
	}

	componentDidMount() {
		// placed before the first paint (a setState here renders at once)
		this.place();
		this.input.current?.focus({ preventScroll: true });
		this.input.current?.select();
		document.addEventListener("mousedown", this.outside, true);
		window.addEventListener("resize", this.resized);
		// the list scrolling under it: it would float off its label
		document.addEventListener("scroll", this.away, true);
	}

	componentWillUnmount() {
		// closed from outside (its ⋯ button again): the typed name is kept too
		if (!this.closed) this.close(true, false);
		document.removeEventListener("mousedown", this.outside, true);
		window.removeEventListener("resize", this.resized);
		document.removeEventListener("scroll", this.away, true);
	}

	componentDidUpdate(prev : IGroupMenu) {
		// the list re-rendered under it (another layout, a card that moved)
		this.place();
		// the browser's event brought the colour that was clicked
		if (this.state.color !== undefined && prev.group.color !== this.props.group.color) this.setState({ color: undefined });
	}

	// under the anchor, its left (or right) edge on the anchor's; moved
	// sideways (and above the anchor, when there is no room under it) to stay
	// inside the popup
	place() {
		const menu = this.ref.current;
		if (!menu) return;
		const a = this.props.anchor.getBoundingClientRect();
		const w = menu.offsetWidth;
		const h = menu.offsetHeight;
		const vw = document.documentElement.clientWidth || window.innerWidth;
		const vh = document.documentElement.clientHeight || window.innerHeight;
		const left = Math.max(EDGE, Math.min(this.props.right ? a.right - w : a.left, vw - w - EDGE));
		let top = a.bottom + 4;
		if (top + h > vh - EDGE && a.top - 4 - h >= EDGE) top = a.top - 4 - h;
		top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
		if (left !== this.state.left || top !== this.state.top) this.setState({ left, top });
	}

	render() {
		const color = this.state.color ?? this.props.group.color;
		const add = this.props.addable.length;
		return createPortal(
			<div
				ref={this.ref}
				className="group-menu"
				role="dialog"
				aria-label="Group options"
				style={{ left: this.state.left, top: this.state.top }}
				onKeyDown={this.key}
				onKeyUp={this.stopKey}
				onKeyPress={this.stopKey}
				onMouseDown={this.stopKey}
				onClick={this.stopKey}
				onDoubleClick={this.stopKey}
				onContextMenu={this.stopKey}
			>
				<input
					className="group-name-input"
					type="text"
					dir="auto"
					aria-label="Group name"
					placeholder="Name the group..."
					value={this.state.name}
					ref={this.input}
					onChange={(e) => this.setState({ name: e.target.value })}
				/>
				<div className="group-swatches" role="radiogroup" aria-label="Group color">
					{GROUP_COLORS.map((c) => (
						<button
							key={c}
							type="button"
							className={"group-swatch" + (c === color ? " current" : "")}
							data-color={c}
							role="radio"
							aria-checked={c === color}
							aria-label={c}
							title={c}
							style={{ "--swatch": groupCss(c) } as React.CSSProperties}
							onKeyDown={nativeButtonKeyDown}
							onClick={() => this.recolor(c)}
						/>
					))}
				</div>
				<div className="group-menu-line" role="separator" />
				{add > 0 ? (
					<button type="button" className="group-menu-item" data-action="add" onKeyDown={nativeButtonKeyDown} onClick={this.add}>
						<span className="group-menu-icon icon group-add" aria-hidden="true" />
						<span className="group-menu-text">Add selected tabs</span>
						<span className="group-menu-count" aria-label={maybePluralize(add, "tab")}>{add}</span>
					</button>
				) : null}
				<button type="button" className="group-menu-item" data-action="new-tab" onKeyDown={nativeButtonKeyDown} onClick={this.newTab}>
					<span className="group-menu-icon icon add" aria-hidden="true" />
					<span className="group-menu-text">New tab in group</span>
				</button>
				<button type="button" className="group-menu-item" data-action="move-window" onKeyDown={nativeButtonKeyDown} onClick={this.moveWindow}>
					<span className="group-menu-icon icon new" aria-hidden="true" />
					<span className="group-menu-text">Move to new window</span>
				</button>
				<button type="button" className="group-menu-item" data-action="ungroup" onKeyDown={nativeButtonKeyDown} onClick={this.ungroup}>
					<span className="group-menu-icon icon group-ungroup" aria-hidden="true" />
					<span className="group-menu-text">Ungroup</span>
				</button>
				<div className="group-menu-line" role="separator" />
				<button type="button" className="group-menu-item" data-action="delete" title={deleteGroupHelp(this.props.tabIds.length, this.props.whole)} onKeyDown={nativeButtonKeyDown} onClick={this.deleteGroup}>
					<span className="group-menu-icon icon trash" aria-hidden="true" />
					<span className="group-menu-text">Delete group</span>
				</button>
			</div>,
			document.body
		);
	}

	// keeps the typed name (when it changed) and closes
	close = (save : boolean, refocus : boolean) => {
		if (this.closed) return;
		this.closed = true;
		const name = this.state.name;
		if (save && name !== this.props.group.title) {
			updateGroup(this.props.group.id, { title: name }).catch((err) => this.props.onError("rename the group", err));
		}
		this.props.onClose(refocus);
	}
	outside = (e : MouseEvent) => {
		const target = e.target as Node | null;
		if (target && this.ref.current?.contains(target)) return;
		// the ⋯ button that opened it closes it itself
		if (target instanceof Element && target.closest(".group-more") === this.props.opener) return;
		this.close(true, false);
	}
	away = (e : Event) => {
		if (e.target instanceof Node && this.ref.current?.contains(e.target)) return;
		this.close(true, false);
	}
	// only a real new size closes it: Firefox's toolbar popup fires `resize` at
	// the same size after every change of the page, this menu's own included
	resized = () => {
		if (sizeChanged(this.size, { width: window.innerWidth, height: window.innerHeight })) this.close(true, false);
	}
	// no key leaves the menu: Enter in the name field keeps it, Escape closes
	// without it (and the popup stays open)
	key = (e : React.KeyboardEvent) => {
		e.stopPropagation();
		e.nativeEvent.stopPropagation();
		if (e.nativeEvent.isComposing) return;
		if (e.key === "Escape") {
			e.preventDefault();
			this.close(false, true);
		} else if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
			e.preventDefault();
			this.close(true, true);
		}
	}
	stopKey = (e : React.SyntheticEvent) => {
		e.stopPropagation();
	}
	recolor = (c : GroupColor) => {
		this.setState({ color: c });
		updateGroup(this.props.group.id, { color: c }).catch((err) => {
			this.setState({ color: undefined });
			this.props.onError("change the group's color", err);
		});
	}
	add = () => {
		const ids = this.props.addable;
		this.close(true, false);
		groupInto(ids, this.props.group.id, this.props.group.windowId).catch((err) => this.props.onError("add the tabs to the group", err));
	}
	// a new tab after the group's last one, in the group, made the active tab
	// (as the window's "Open a new tab" does)
	newTab = () => {
		this.close(true, false);
		newTabInGroup(this.props.group.id).catch((err) => this.props.onError("open a new tab in the group", err));
	}
	moveWindow = () => {
		this.close(true, false);
		this.props.onMoveWindow();
	}
	deleteGroup = () => {
		// the name is not kept: the group goes, and Undo brings back the one it had
		this.close(false, false);
		this.props.onDelete();
	}
	ungroup = () => {
		const id = this.props.group.id;
		const ids = this.props.tabIds;
		// the name is not kept: the group goes
		this.close(false, false);
		ungroupAll(id, ids).catch((err) => this.props.onError("ungroup the tabs", err));
	}
}
