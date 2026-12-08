import { Tab } from "@views";
import * as React from "react";

export interface IWindowState {
	name: string,
	auto_name: string,
	color: string,
	tabsKey: string,
	hidden: boolean,
	// a tab drag is over this window and a drop here would do something
	dropTarget: boolean,
	tabrefs: Map<number, React.RefObject<Tab>>,
}