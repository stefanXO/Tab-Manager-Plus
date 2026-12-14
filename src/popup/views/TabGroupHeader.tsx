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
// group. It keeps the focus where it was (the search box, the list), as the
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
}

interface ITabGroupHeaderState {
	menu : boolean;
	// another group is dragged over it, and would go before this group
	dropOver : boolean;
}

export class TabGroupHeader extends React.Component<ITabGroupHeader, ITabGroupHeaderState> {
	state : ITabGroupHeaderState = { menu: false, dropOver: false };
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
			(this.state.dropOver ? " drop-before" : "") +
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
						{...actionHelp("Group options\nRename the group, change its color, add the selected tabs or ungroup it.")}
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
						addable={this.props.addable}
						onClose={this.closeMenu}
						onError={this.failed}
						onMoveWindow={() => this.context.groupToNewWindow(group.id, !!this.props.incognito)}
					/>
				) : null}
			</div>
		);
	}
	toggle = (e : React.MouseEvent) => {
		this.stop(e);
		this.context.toggleBrowserCollapse(this.props.group.id);
		// the focus goes back where it was before the press
		const before = this.focusBefore;
		this.focusBefore = null;
		if (before instanceof HTMLElement && before !== this.ref.current && document.activeElement === this.ref.current) before.focus({ preventScroll: true });
	}
	// a press on the label: remembered, not stopped (a drag starts from it)
	press = (e : React.MouseEvent) => {
		if (e.button !== 0) return;
		this.focusBefore = document.activeElement;
	}
	// The whole group is dragged: its id, window and tabs (../dragPayload.ts
	// GROUP_DRAG), a drag image like the label. Not from ⋯.
	dragStart = (e : React.DragEvent<HTMLDivElement>) => {
		if (e.target instanceof Element && e.target.closest(".group-more")) {
			e.preventDefault();
			return;
		}
		e.stopPropagation();
		const g = this.props.group;
		const data = this.context.dragGroup(e, { groupId: g.id, windowId: g.windowId, tabIds: this.props.tabIds }, groupLabel(g), groupCss(g.color));
		e.dataTransfer.setData(GROUP_DRAG, data);
		// Firefox starts no drag without text
		e.dataTransfer.setData("Text", groupLabel(g));
		e.dataTransfer.effectAllowed = "move";
	}
	// Another group dragged onto this one goes before it (TabManager's
	// openDropOver answers as for a drop before this group's first tab). Tab
	// drags are left to the window around.
	dragOver = (e : React.DragEvent<HTMLDivElement>) => {
		if (!isGroupDrag(e.dataTransfer?.types)) return;
		e.preventDefault();
		e.stopPropagation();
		const first = this.props.tabIds[0];
		const ok = first !== undefined && this.context.openDropOver(this.props.group.windowId, first, true);
		e.dataTransfer.dropEffect = ok ? "move" : "none";
		if (ok !== this.state.dropOver) this.setState({ dropOver: ok });
	}
	dragLeave = (e : React.DragEvent<HTMLDivElement>) => {
		if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
		this.dropOff();
	}
	drop = (e : React.DragEvent<HTMLDivElement>) => {
		if (!isGroupDrag(e.dataTransfer?.types)) return;
		e.preventDefault();
		e.stopPropagation();
		const ok = this.state.dropOver;
		this.dropOff();
		const first = this.props.tabIds[0];
		if (ok && first !== undefined) this.context.drop(first, true, readTabDrag(e.dataTransfer));
	}
	dropOff = () => {
		if (this.state.dropOver) this.setState({ dropOver: false });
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
