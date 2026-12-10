"use strict";

import * as React from "react";
import {DescribedOption, Description, LABEL_STYLE, OptionTitle} from "./shared";

// One of several values, too many for a segmented row (ChoiceOption): a
// drop-down on the line where a switch would be, the title label after it.
export function SelectOption<T extends string>({ id, help, label, description, notes, icon, value, choices, onChange } : DescribedOption & {
	value : T,
	choices : readonly { value : T, label : string }[],
	onChange : (value : T) => void
}) {
	return (
		<div className="toggle-box" {...help}>
			<select className="option-select" id={id} name={id} value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>
				{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
			</select>
			<label className="textlabel" htmlFor={id} style={LABEL_STYLE}>
				<OptionTitle icon={icon}>{label}</OptionTitle>
			</label>
			<Description text={description} notes={notes} />
		</div>
	);
}
