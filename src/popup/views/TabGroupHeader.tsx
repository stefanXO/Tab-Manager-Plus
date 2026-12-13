"use strict";

import * as React from "react";
import {maybePluralize} from "@helpers/utils";
import {TabGroup, groupCss, groupLabel} from "@helpers/tabGroups";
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
}

// the buttons: class (its image), name, and what it does
const BUTTONS : [string, string, string][] = [
	["group-recolor", "Change the group's color", "Gives the group the next color the browser has."],
	["group-rename", "Rename the group", "Type the new name, then press Enter."],
	["group-add", "Add the selected tabs to the group", "Puts the selected tabs of this window in the group."],
	["group-ungroup", "Ungroup the tabs", "Takes every tab out of the group. The tabs stay open."],
];

export class TabGroupHeader extends React.Component<ITabGroupHeader> {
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
				<span className={"group-name" + (group.title === "" ? " unnamed" : "")} dir="auto">{groupLabel(group)}</span>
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
					{BUTTONS.map(([cls, label, does]) => (
						<div
							key={cls}
							className={"icon group-button " + cls}
							role="button"
							{...ACTION_BUTTON}
							aria-label={label}
							{...actionHelp(label + "\n" + does)}
							onClick={this.stop}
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
	// a click on the header does not reach the window card (which would focus
	// the window and close the popup); the buttons do nothing else yet
	stop = (e : React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		e.nativeEvent.stopPropagation();
	}
}
