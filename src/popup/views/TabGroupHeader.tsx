"use strict";

import * as React from "react";
import {groupColor, groupLabel, nextColor, updateTabGroup, ungroupTabs, groupTabs} from "@helpers/tabGroups";
import type {TabGroupInfo} from "@helpers/tabGroups";
import {maybePluralize} from "@helpers/utils";
import {actionHelp} from "../actionHelp";
import {ACTION_BUTTON} from "../buttonKeys";

export interface ITabGroupHeader {
	group : TabGroupInfo,
	// the ids of the group's tabs
	tabIds : number[],
	// the selected tabs of the same window that are not in the group
	addable : number[],
	// in a tile layout the header is the first item of the group's box
	inBox : boolean
}

// The line that names a tab group: its color dot (click: the next color), its
// name (click: collapse / expand the group in the browser; the pencil renames
// it), and the buttons that take the selected tabs in and the tabs out. The
// changes go to the browser, whose events bring them back here.
export class TabGroupHeader extends React.Component<ITabGroupHeader, { editing : boolean, name : string }> {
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
		this.run("collapse the group", updateTabGroup(this.props.group.id, {collapsed: !this.props.group.collapsed}));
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
		this.run("ungroup the tabs", ungroupTabs(this.props.tabIds));
	}

	render() {
		const {group, tabIds, addable, inBox} = this.props;
		const label = groupLabel(group);
		return (
			<div
				className={"tab-group-header" + (inBox ? " in-box" : "") + (group.collapsed ? " collapsed" : "") + (group.title ? "" : " unnamed")}
				style={{"--group-color": groupColor(group.color)} as React.CSSProperties}
				onClick={(e) => e.stopPropagation()}
			>
				<span
					className="group-dot"
					role="button"
					{...ACTION_BUTTON}
					aria-label="Change the group's color"
					{...actionHelp("Change the group's color\nSteps to the next color of the browser's tab groups")}
					onClick={this.recolor}
				/>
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
						aria-label={(group.collapsed ? "Expand " : "Collapse ") + label}
						{...actionHelp((group.collapsed ? "Expand the group\n" : "Collapse the group\n") + "In the browser's tab strip. " + maybePluralize(tabIds.length, "tab") + " in " + label)}
						onClick={this.collapse}
						onDoubleClick={this.edit}
					>
						{label}{group.collapsed ? " (collapsed)" : ""}
					</span>
				)}
				<span className="group-buttons">
					<span
						className="group-button"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Rename the group"
						{...actionHelp("Rename the group")}
						onClick={this.edit}
					>Rename</span>
					{addable.length > 0 ? (
						<span
							className="group-button"
							role="button"
							{...ACTION_BUTTON}
							aria-label="Add the selected tabs to the group"
							{...actionHelp("Add the selected tabs\nWill put " + maybePluralize(addable.length, "selected tab") + " in " + label)}
							onClick={this.add}
						>Add selected</span>
					) : null}
					<span
						className="group-button"
						role="button"
						{...ACTION_BUTTON}
						aria-label="Ungroup the tabs"
						{...actionHelp("Ungroup\nTakes " + maybePluralize(tabIds.length, "tab") + " out of the group. The tabs stay open.")}
						onClick={this.ungroup}
					>Ungroup</span>
				</span>
			</div>
		);
	}
}
