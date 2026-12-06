"use strict";

import * as React from "react";
import {ControlLabel, DescribedOption, Description, LEFT_LABEL_STYLE, OptionTitle} from "./shared";
import {typedInBounds, settledNumber, boundsOf, fieldAfterValue} from "../../numberField";

// A number field. `labelFirst`: the title label goes before the field (the
// popup size fields) instead of after it. No description when none is given.
// The field keeps what is typed as a draft and, while typing, hands `onChange`
// only a whole number inside min / max (../../numberField.ts), so the 6 on the
// way to 600 is not applied; when the field is left, the draft settles on a
// number in bounds or goes back to the value.
// A wheel event takes the focus away (blurOnWheel): the browser steps a
// focused number field on every notch, and each step would be stored.
export function NumberOption({ id, help, label, description, notes, icon, value, onChange, min, max, step, className = "", labelFirst = false } : DescribedOption & {
	value : number,
	onChange : (value : number) => void,
	min : string,
	max? : string,
	step? : string,
	className? : string,
	labelFirst? : boolean
}) {
	const [draft, setDraft] = React.useState<string | null>(null);
	// a value changed elsewhere (a refused save put the stored number back,
	// an import) replaces the draft, unless the draft handed it over itself
	const [seen, setSeen] = React.useState(value);
	const field = fieldAfterValue({ seen, draft }, value, boundsOf(min, max));
	if (field.seen !== seen) setSeen(field.seen);
	if (field.draft !== draft) setDraft(field.draft);
	const text = draft === null ? String(value) : draft;
	const change = (e : React.ChangeEvent<HTMLInputElement>) => {
		const typed = e.target.value;
		setDraft(typed);
		const n = typedInBounds(typed, boundsOf(min, max));
		if (n !== null && n !== value) onChange(n);
	};
	const leave = () => {
		if (draft === null) return;
		const settled = settledNumber(draft, value, boundsOf(min, max));
		setDraft(null);
		if (settled !== value) onChange(settled);
	};
	const title = (
		<label className="textlabel" htmlFor={id} style={LEFT_LABEL_STYLE}>
			<OptionTitle icon={icon}>{label}</OptionTitle>
		</label>
	);
	return (
		<div className={"toggle-box" + (className && " " + className)} {...help}>
			{labelFirst && title}
			<input type="number" min={min} max={max} step={step} onChange={change} onBlur={leave} onWheel={blurOnWheel} value={text} id={id} name={id} />
			<ControlLabel id={id} />
			{!labelFirst && title}
			{description !== undefined && <Description text={description} notes={notes} />}
		</div>
	);
}

// A focused number field counts up and down when the wheel (or a trackpad
// swipe) passes over it. Scrolling the options with the pointer over the tab
// limit set it to 0 or to any other number, unnoticed. Without the focus the
// browser leaves the number alone and scrolls the page.
export function blurOnWheel(e : React.WheelEvent<HTMLInputElement>) : void {
	e.currentTarget.blur();
}
