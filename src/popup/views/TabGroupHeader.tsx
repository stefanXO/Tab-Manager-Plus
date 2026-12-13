"use strict";

import * as React from "react";
import {maybePluralize} from "@helpers/utils";
import {TabGroup, groupCss, groupLabel, nextColor, updateGroup, groupInto, ungroupAll} from "@helpers/tabGroups";
import {refusedText} from "../notices";
import {ManagerContext, ITabManagerActions} from "../context";
import {actionHelp} from "../actionHelp";
import {ACTION_BUTTON} from "../buttonKeys";

// The line above a run of tabs that are in one of the browser's tab groups
// (Window.tsx): a dot in the group's color that folds the run in this list,
// the group's name, how many tabs the run has (also while it is folded) and
// the group's buttons. In the tile views it is the first line of the group's
// box. Its images are the icon set's (GROUP_CLASSES in src/icons/css.ts).

interface ITabGroupHeader {
	group : TabGroup;
	// the tabs in the run
	count : number;
	// folded in this list (not in the browser: that is group.collapsed)
	collapsed : boolean;
	// the ids of the tabs in the run
	tabIds : number[];
	// the selected open tabs of the window that are not in this group
	addable : number[];
}

interface ITabGroupHeaderState {
	// the name being typed; undefined while the name is only shown
	editing? : string;
}

// the buttons: class (its image), name, and what it does
const BUTTONS : [string, string, string][] = [
	["group-recolor", "Change the group's color", "Gives the group the next color the browser has."],
	["group-rename", "Rename the group", "Type the new name, then press Enter."],
	["group-add", "Add the selected tabs to the group", "Puts the selected tabs of this window in the group."],
	["group-ungroup", "Ungroup the tabs", "Takes every tab out of the group. The tabs stay open."],
];

export class TabGroupHeader extends React.Component<ITabGroupHeader, ITabGroupHeaderState> {
	state : ITabGroupHeaderState = {};
	static contextType = ManagerContext;
	declare context : ITabManagerActions;

	render() {
		const {group, count, collapsed} = this.props;
		const toggle = collapsed ? "Expand the group" : "Collapse the group";
		return (
			<div
				className={"tab-group-header" + (collapsed ? " collapsed" : "") + (group.collapsed ? " browser-collapsed" : "")}
				style={{ "--group-color": groupCss(group.color) } as React.CSSProperties}
				data-hover={groupLabel(group) + "\n" + maybePluralize(count, "tab") + " in this group"}
				onClick={this.stop}
			>
				<div
					className="group-toggle"
					role="button"
					{...ACTION_BUTTON}
					aria-label={toggle}
					aria-expanded={!collapsed}
					{...actionHelp(toggle + "\n" + (collapsed ? "Shows the group's tabs in this list again." : "Hides the group's tabs in this list. The browser keeps the group open."))}
					onClick={this.toggle}
				/>
				{this.state.editing === undefined ? (
					<span className={"group-name" + (group.title === "" ? " unnamed" : "")} dir="auto">{groupLabel(group)}</span>
				) : (
					<input
						className="group-name-input"
						type="text"
						dir="auto"
						aria-label="Group name"
						placeholder="Name the group..."
						value={this.state.editing}
						autoFocus={true}
						onFocus={(e) => e.target.select()}
						onChange={(e) => this.setState({ editing: e.target.value })}
						onKeyDown={this.nameKey}
						onKeyUp={this.stopKey}
						onBlur={this.saveName}
						onClick={this.stop}
					/>
				)}
				<span className="group-count" role="img" aria-label={maybePluralize(count, "tab")}>{count}</span>
				{group.collapsed ? (
					<span
						className="group-browser-collapsed"
						role="img"
						aria-label="Collapsed in the browser"
						data-hover={"Collapsed in the browser\nThe browser shows this group folded. Its tabs are dimmed here."}
					/>
				) : null}
				<span className="group-buttons">
					{BUTTONS.filter(([cls]) => cls !== "group-add" || this.props.addable.length > 0).map(([cls, label, does]) => (
						<div
							key={cls}
							className={"icon group-button " + cls}
							role="button"
							{...ACTION_BUTTON}
							aria-label={label}
							{...actionHelp(label + "\n" + does)}
							onClick={this.clicks[cls]}
						/>
					))}
				</span>
			</div>
		);
	}
	toggle = (e : React.MouseEvent) => {
		this.stop(e);
		this.context.toggleGroupCollapsed(this.props.group.id);
	}
	clicks : Record<string, (e : React.MouseEvent) => void> = {
		"group-recolor": (e) => this.run(e, "change the group's color", () => updateGroup(this.props.group.id, { color: nextColor(this.props.group.color) })),
		"group-rename": (e) => { this.stop(e); this.setState({ editing: this.props.group.title }); },
		"group-add": (e) => this.run(e, "add the tabs to the group", () => groupInto(this.props.addable, this.props.group.id)),
		"group-ungroup": (e) => this.run(e, "ungroup the tabs", () => ungroupAll(this.props.group.id, this.props.tabIds)),
	};
	// the browser's group events refresh the list afterwards
	run = async (e : React.MouseEvent, what : string, act : () => Promise<void>) => {
		this.stop(e);
		try {
			await act();
		} catch (err) {
			console.error("could not " + what, err);
			this.context.showError(refusedText(what, err));
		}
	}
	// Enter saves, Escape cancels; no key typed in the box reaches the popup's
	// own keys (search, arrows, Ctrl+Backspace, Escape closing the popup)
	nameKey = (e : React.KeyboardEvent<HTMLInputElement>) => {
		e.stopPropagation();
		e.nativeEvent.stopPropagation();
		if (e.key === "Enter") {
			e.preventDefault();
			this.saveName();
		} else if (e.key === "Escape") {
			e.preventDefault();
			this.setState({ editing: undefined });
		}
	}
	stopKey = (e : React.KeyboardEvent) => {
		e.stopPropagation();
	}
	saveName = async () => {
		const name = this.state.editing;
		if (name === undefined) return;
		this.setState({ editing: undefined });
		if (name === this.props.group.title) return;
		try {
			await updateGroup(this.props.group.id, { title: name });
		} catch (err) {
			console.error("could not rename the group", err);
			this.context.showError(refusedText("rename the group", err));
		}
	}
	// a click on the header does not reach the window card (which would focus
	// the window and close the popup); the buttons stop it too
	stop = (e : React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		e.nativeEvent.stopPropagation();
	}
}
