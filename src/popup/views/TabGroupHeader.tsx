"use strict";

import * as React from "react";
import {maybePluralize} from "@helpers/utils";
import {TabGroup, groupLabel, groupCss, labelCells, labelLines} from "@helpers/tabGroups";
import {GROUP_DRAG, isGroupDrag, readTabDrag} from "../dragPayload";
import {DRAG_DONE} from "../dragDone";
import {refusedText} from "../notices";
import {ManagerContext, ITabManagerActions} from "../context";
import {actionHelp} from "../actionHelp";
import {ACTION_BUTTON} from "../buttonKeys";
import {GroupMenu} from "./GroupMenu";

// The name of a browser tab group at the start of its run (./groupBand.tsx).
//
// Tile views: a label 1 or 2 tiles wide (labelCells) with a bar in the
// group's colour and the name in bold, on one line or, when it does not fit
// one, on two smaller lines (labelLines; the CSS picks the one for the
// layout) and cut after them; an unnamed group shows a dot. List: a
// slim header line, its chevron over the favicons, the name over the titles,
// then "8 tabs".
//
// A click collapses or expands the group in the browser
// (toggleBrowserCollapse): the popup and the browser's tab strip share that
// state. Collapsed, the label stands alone with the number of tabs and a ›
// in its bottom right corner. The "⋯" button, shown on hover and on keyboard
// focus on the top right corner (at the end of the List's line), opens the
// group's options (./GroupMenu.tsx). The full name is in the hover card.
//
// An open window's label or header line can be dragged: the whole group
// goes where it is dropped (TabManager.dragGroup, moveGroupTo). Not from ⋯,
// not while the menu is open. Another group dragged onto it goes before this
// group (its first half) or after it (its second half). It keeps the focus where it was (the search box, the list), as the
// action buttons do, without stopping the press, which would stop the drag.
//
// On a saved window (`interactive` false) only the name shows: no click, no
// menu, no drag, never collapsed.

interface ITabGroupHeader {
	group : TabGroup;
	// the tabs in the run
	count : number;
	// the list's header line, else the tile views' label
	list : boolean;
	// an open window's group: collapses, has the menu
	interactive : boolean;
	// the ids of the tabs in the run
	tabIds : number[];
	// the selected open tabs of the window that are not in this group
	addable : number[];
	// the window is a private one ("Move to new window" makes a private one)
	incognito? : boolean;
	// the group is every tab of the window
	whole? : boolean;
}

interface ITabGroupHeaderState {
	menu : boolean;
	// another group is dragged over it, and would go before or after this group
	dropOver : "" | "before" | "after";
}

export class TabGroupHeader extends React.Component<ITabGroupHeader, ITabGroupHeaderState> {
	state : ITabGroupHeaderState = { menu: false, dropOver: "" };
	// what had the focus when the press began (keepFocus without stopping the press)
	private focusBefore : Element | null = null;

	componentDidMount() {
		document.addEventListener(DRAG_DONE, this.dropOff);
	}
	componentWillUnmount() {
		document.removeEventListener(DRAG_DONE, this.dropOff);
	}
	static contextType = ManagerContext;
	declare context : ITabManagerActions;
	private readonly ref = React.createRef<HTMLDivElement>();
	private readonly more = React.createRef<HTMLDivElement>();

	render() {
		const {group, count, list, interactive} = this.props;
		const collapsed = interactive && group.collapsed;
		const name = group.title.trim();
		const label = groupLabel(group);
		const toggle = collapsed ? "Expand the group" : "Collapse the group";
		const tabs = maybePluralize(count, "tab");
		const cells = labelCells(name);
		const tile = "tab-group-label cells-" + cells +
			(cells === 1 && [...name].length === 1 ? " initial" : "") +
			(cells === 2 && labelLines(name, false) === 2 ? " two" : "") +
			(cells === 2 && labelLines(name, true) === 2 ? " two-big" : "");
		const className = (list ? "tab-group-header" : tile) +
			(collapsed ? " collapsed" : "") +
			(this.state.menu ? " open" : "") +
			(this.state.dropOver ? " drop-" + this.state.dropOver : "") +
			(interactive ? "" : " static");
		const act = interactive ? {
			role: "button",
			...ACTION_BUTTON,
			"aria-expanded": !collapsed,
			"aria-label": label + ", " + tabs + ". " + toggle,
			...actionHelp(label + "\n" + tabs + " in this group. A click " + (collapsed ? "expands" : "collapses") + " it here and in the browser. Drag it to move the whole group."),
			onClick: this.toggle,
			onMouseDown: this.press,
			draggable: !this.state.menu,
			onDragStart: this.dragStart,
			onDragEnd: this.dragEnd,
			onDragOver: this.dragOver,
			onDragLeave: this.dragLeave,
			onDrop: this.drop,
		} : { "data-hover": label + "\n" + tabs + " in this group", onClick: this.stop };
		return (
			<div ref={this.ref} className={className} {...act}>
				{list ? <span className="group-chevron" aria-hidden="true" /> : null}
				<span className={"group-name" + (name === "" ? " unnamed" : "")} dir="auto">{list ? label : name}</span>
				{list ? <span className="group-count">{tabs}</span> : null}
				{!list && collapsed ? (
					<span className="group-count">{count}<span className="group-chevron" aria-hidden="true" /></span>
				) : null}
				{interactive ? (
					<div
						ref={this.more}
						className="group-more"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Group options"
						aria-haspopup="dialog"
						aria-expanded={this.state.menu}
						{...actionHelp("Group options\nRename the group, change its color, add the selected tabs, open a new tab in it, move it to a new window, ungroup it or delete it with its tabs.")}
						onClick={this.toggleMenu}
					>
						<svg viewBox="0 0 12 4" aria-hidden="true"><circle cx="2" cy="2" r="1.3" /><circle cx="6" cy="2" r="1.3" /><circle cx="10" cy="2" r="1.3" /></svg>
					</div>
				) : null}
				{this.state.menu && this.ref.current ? (
					<GroupMenu
						group={group}
						// the list: under its ⋯ button at the line's right end, not
						// under the whole line; the tile views: under the label
						anchor={list && this.more.current ? this.more.current : this.ref.current}
						right={list}
						opener={this.more.current}
						tabIds={this.props.tabIds}
						whole={!!this.props.whole}
						addable={this.props.addable}
						onClose={this.closeMenu}
						onError={this.failed}
						onMoveWindow={() => this.context.groupToNewWindow(group.id)}
						onDelete={() => this.context.closeGroup(group.id, this.props.tabIds)}
					/>
				) : null}
			</div>
		);
	}
	toggle = (e : React.MouseEvent) => {
		this.stop(e);
		this.context.toggleBrowserCollapse(this.props.group.id);
		// a mouse click: the focus goes back where it was before the press
		if (e.detail > 0) this.refocus();
		else this.focusBefore = null;
	}
	// gives the focus back to what had it before the press, if the label took it
	private refocus() {
		const before = this.focusBefore;
		this.focusBefore = null;
		if (before instanceof HTMLElement && before !== this.ref.current && document.activeElement === this.ref.current) before.focus({ preventScroll: true });
	}
	// a press on the label: remembered, not stopped (a drag starts from it). A
	// press on ⋯ starts no drag and leaves the focus alone (its own handler
	// keeps it where it is)
	press = (e : React.MouseEvent) => {
		if (e.button !== 0) return;
		this.pressOnMore = e.target instanceof Element && !!e.target.closest(".group-more");
		this.focusBefore = this.pressOnMore ? null : document.activeElement;
	}
	// whether the press that starts this drag was on ⋯
	private pressOnMore = false;
	// the event is the label's own, not one of its menu's (the menu is a
	// portal: React passes its events up to here, though it is not inside)
	private own(e : React.SyntheticEvent) : boolean {
		return e.target instanceof Node && !!this.ref.current?.contains(e.target);
	}
	// The whole group is dragged: its id, window and tabs (../dragPayload.ts
	// GROUP_DRAG; no text, so a drop on the address bar or a page searches for
	// nothing and shows nothing of the group), a drag image like the label.
	// Not from ⋯, not while the menu is open, not a drag of something inside
	// it (selected text).
	dragStart = (e : React.DragEvent<HTMLDivElement>) => {
		if (!this.own(e) || e.target !== e.currentTarget) return;
		if (this.pressOnMore || this.state.menu) {
			e.preventDefault();
			return;
		}
		e.stopPropagation();
		const g = this.props.group;
		const data = this.context.dragGroup(e, { groupId: g.id, windowId: g.windowId, tabIds: this.props.tabIds }, groupLabel(g), groupCss(g.color));
		e.dataTransfer.setData(GROUP_DRAG, data);
		e.dataTransfer.effectAllowed = "move";
	}
	// the drag ended: the focus goes back where it was before the press
	dragEnd = () => {
		this.pressOnMore = false;
		this.refocus();
	}
	// Another group dragged onto this one goes before it when over its first
	// half, after it over the second (left / right in the tiles, top / bottom
	// for the List's header line): TabManager's openDropOver answers as for a
	// drop before this group's first tab or after its last. The card around
	// shows no outline then (Window.dragOver sees the mark). Tab drags are left
	// to the window around.
	dragOver = (e : React.DragEvent<HTMLDivElement>) => {
		if (!isGroupDrag(e.dataTransfer?.types) || !this.own(e)) return;
		e.preventDefault();
		(e.nativeEvent as DragEvent & { groupTarget? : boolean }).groupTarget = true;
		const side = this.side(e);
		const ids = this.props.tabIds;
		const tab = side === "before" ? ids[0] : ids[ids.length - 1];
		const ok = tab !== undefined && this.context.openDropOver(this.props.group.windowId, tab, side === "before");
		e.dataTransfer.dropEffect = ok ? "move" : "none";
		const over = ok ? side : "";
		if (over !== this.state.dropOver) this.setState({ dropOver: over });
	}
	private side(e : React.DragEvent<HTMLDivElement>) : "before" | "after" {
		const r = e.currentTarget.getBoundingClientRect();
		const first = this.props.list ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2;
		return first ? "before" : "after";
	}
	dragLeave = (e : React.DragEvent<HTMLDivElement>) => {
		if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
		this.dropOff();
	}
	drop = (e : React.DragEvent<HTMLDivElement>) => {
		if (!isGroupDrag(e.dataTransfer?.types) || !this.own(e)) return;
		e.preventDefault();
		e.stopPropagation();
		const side = this.state.dropOver;
		this.dropOff();
		const ids = this.props.tabIds;
		const tab = side === "before" ? ids[0] : ids[ids.length - 1];
		if (side && tab !== undefined) this.context.drop(tab, side === "before", readTabDrag(e.dataTransfer));
	}
	dropOff = () => {
		if (this.state.dropOver) this.setState({ dropOver: "" });
	}
	toggleMenu = (e : React.MouseEvent) => {
		this.stop(e);
		this.setState((s) => ({ menu: !s.menu }));
	}
	closeMenu = (refocus : boolean) => {
		this.setState({ menu: false });
		if (refocus) this.more.current?.focus();
	}
	failed = (what : string, err : unknown) => {
		console.error("could not " + what, err);
		this.context.showError(refusedText(what, err));
	}
	// a click here does not reach the window card (which would focus the
	// window and close the popup, or restore a saved one)
	stop = (e : React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		e.nativeEvent.stopPropagation();
	}
}
