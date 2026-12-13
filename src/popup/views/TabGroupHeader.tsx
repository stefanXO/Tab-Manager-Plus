"use strict";

import * as React from "react";
import {groupColor, groupLabel, nextColor, updateTabGroup, ungroupGroup, groupTabs} from "@helpers/tabGroups";
import type {TabGroupInfo} from "@helpers/tabGroups";
import {maybePluralize} from "@helpers/utils";
import {ManagerContext, ITabManagerActions} from "../context";
import {actionHelp} from "../actionHelp";
import {ACTION_BUTTON} from "../buttonKeys";

export interface ITabGroupHeader {
	group : TabGroupInfo,
	// the ids of the group's tabs
	tabIds : number[],
	// the selected tabs of the same window that are not in the group
	addable : number[],
	// the group is collapsed in the list: its tabs are hidden
	collapsed : boolean,
	// in a tile layout the header is the first item of the group's box
	inBox : boolean
}

// The line that names a tab group: its color dot (click: the next color), its
// name (click: collapse / expand the group in the browser; the pencil renames
// it), and the buttons that take the selected tabs in and the tabs out. The
// changes go to the browser, whose events bring them back here.
export class TabGroupHeader extends React.Component<ITabGroupHeader, { editing : boolean, name : string }> {
	static contextType = ManagerContext;
	declare context : ITabManagerActions;
	state = { editing: false, name: "" };

	private stop(e : React.SyntheticEvent) {
		e.stopPropagation();
		e.preventDefault();
	}
	private run(what : string, task : Promise<unknown>) {
		task.catch((err) => console.error("could not " + what, err));
	}
	recolor = (e : React.SyntheticEvent) => {
		this.stop(e);
		this.run("recolor the group", updateTabGroup(this.props.group.id, {color: nextColor(this.props.group.color)}));
	}
	collapse = (e : React.SyntheticEvent) => {
		this.stop(e);
		// in the list, and in the browser too with the sync setting (TabManager)
		this.context.toggleGroupCollapsed(this.props.group);
	}
	edit = (e : React.SyntheticEvent) => {
		this.stop(e);
		this.setState({editing: true, name: this.props.group.title});
	}
	commit = () => {
		if (!this.state.editing) return;
		this.setState({editing: false});
		if (this.state.name !== this.props.group.title) this.run("rename the group", updateTabGroup(this.props.group.id, {title: this.state.name}));
	}
	cancel = () => this.setState({editing: false});
	onKey = (e : React.KeyboardEvent<HTMLInputElement>) => {
		e.stopPropagation();
		if (e.key === "Enter") this.commit();
		else if (e.key === "Escape") this.cancel();
	}
	add = (e : React.SyntheticEvent) => {
		this.stop(e);
		this.run("group the tabs", groupTabs(this.props.addable, this.props.group.id));
	}
	ungroup = (e : React.SyntheticEvent) => {
		this.stop(e);
		this.run("ungroup the tabs", ungroupGroup(this.props.group.id, this.props.tabIds));
	}

	render() {
		const {group, tabIds, addable, inBox, collapsed} = this.props;
		const label = groupLabel(group);
		return (
			<div
				className={"tab-group-header" + (inBox ? " in-box" : "") + (collapsed ? " collapsed" : "") + (group.title ? "" : " unnamed")}
				style={{"--group-color": groupColor(group.color)} as React.CSSProperties}
				onClick={(e) => e.stopPropagation()}
			>
				<span
					className={"group-toggle " + (collapsed ? "is-collapsed" : "is-open")}
					role="button"
					{...ACTION_BUTTON}
					aria-label={(collapsed ? "Expand " : "Collapse ") + label}
					{...actionHelp((collapsed ? "Expand the group\n" : "Collapse the group\n") + (collapsed ? "Shows its " : "Hides its ") + maybePluralize(tabIds.length, "tab") + " in this list")}
					onClick={this.collapse}
				>
					{collapsed ? (
						<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
							<circle cx="8" cy="8" r="7.5" fill="currentColor" />
							<path d="M6.3 4.6 L10 8 L6.3 11.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
					) : (
						<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
							<circle cx="8" cy="8" r="6.7" fill="none" stroke="currentColor" strokeWidth="1.6" />
							<path d="M4.9 6.7 L8 10 L11.1 6.7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
					)}
				</span>
				{this.state.editing ? (
					<input
						className="group-name-input"
						autoFocus
						value={this.state.name}
						placeholder="Group name"
						onChange={(e) => this.setState({name: e.target.value})}
						onKeyDown={this.onKey}
						onBlur={this.commit}
						onClick={(e) => e.stopPropagation()}
					/>
				) : (
					<span
						className="group-name"
						dir="auto"
						role="button"
						{...ACTION_BUTTON}
						aria-label={(collapsed ? "Expand " : "Collapse ") + label}
						{...actionHelp((collapsed ? "Expand the group\n" : "Collapse the group\n") + maybePluralize(tabIds.length, "tab") + " in " + label + ". Double-click to rename.")}
						onClick={this.collapse}
						onDoubleClick={this.edit}
					>
						{label}
					</span>
				)}
				{group.collapsed ? (
					<span
						className="group-browser-collapsed"
						role="img"
						aria-label="Collapsed in the browser"
						{...actionHelp("Collapsed in the browser\nIts tabs are hidden in the browser's tab strip, so they show dimmed here")}
					>
						<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
							<rect x="1" y="3" width="10" height="6" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
							<path d="M4 6 H8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
						</svg>
					</span>
				) : null}
				<span className="group-buttons">
					<span
						className="group-button"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Rename the group"
						{...actionHelp("Rename the group")}
						onClick={this.edit}
					>
						<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
							<path d="M2 10 L2.5 7.6 L8.2 1.9 L10.1 3.8 L4.4 9.5 Z M7.3 2.8 L9.2 4.7" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
						</svg>
					</span>
					<span
						className="group-button"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Change the group's color"
						{...actionHelp("Change the group's color\nSteps to the next color of the browser's tab groups")}
						onClick={this.recolor}
					>
						<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
							<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.1" />
							<path d="M6 1.4 A4.6 4.6 0 0 1 6 10.6 Z" fill="currentColor" />
						</svg>
					</span>
					{addable.length > 0 ? (
						<span
							className="group-button"
							role="button"
							{...ACTION_BUTTON}
							aria-label="Add the selected tabs to the group"
							{...actionHelp("Add the selected tabs\nWill put " + maybePluralize(addable.length, "selected tab") + " in " + label)}
							onClick={this.add}
						>
							<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
								<path d="M6 2 V10 M2 6 H10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
							</svg>
						</span>
					) : null}
					<span
						className="group-button"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Ungroup the tabs"
						{...actionHelp("Ungroup\nTakes " + maybePluralize(tabIds.length, "tab") + " out of the group. The tabs stay open.")}
						onClick={this.ungroup}
					>
						<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
							<path d="M3 3 L9 9 M9 3 L3 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
						</svg>
					</span>
				</span>
				{collapsed ? (
					<span
						className="group-count"
						role="img"
						aria-label={maybePluralize(tabIds.length, "tab") + " hidden"}
						{...actionHelp("Collapsed\n" + maybePluralize(tabIds.length, "tab") + " hidden in this list")}
					>{tabIds.length}</span>
				) : null}
			</div>
		);
	}
}
