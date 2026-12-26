// Returns a function, that, as long as it continues to be invoked, will not
// be triggered. The function will be called after it stops being called for
// N milliseconds. If `immediate` is passed, trigger the function on the
// leading edge, instead of the trailing.
// Runs func at most once per wait: the first call starts the timer, calls
// while it runs are folded into that one run. Unlike debounce, steady calls
// cannot push the run back forever.
export function throttle(func : () => unknown, wait : number) : () => void {
	let timeout : ReturnType<typeof setTimeout> | null = null;
	return function () {
		if (timeout !== null) return;
		timeout = setTimeout(function () {
			timeout = null;
			func();
		}, wait);
	};
}

// Calls `func` once `wait` ms have passed without another call. `maxWait`
// (ms, 0: none): calls that keep coming hold it back no longer than that,
// counted from the first call that is still waiting.
export function debounce(func, wait, immediate = false, maxWait = 0) {
	var timeout;
	var first = null;
	return function (this : unknown) {
		var context = this, args = arguments;
		var later = function later() {
			timeout = null;
			first = null;
			if (!immediate) func.apply(context, args);
		};
		var callNow = immediate && !timeout;
		clearTimeout(timeout);
		var delay = wait;
		if (maxWait > 0) {
			var now = Date.now();
			if (first === null) first = now;
			delay = Math.max(0, Math.min(wait, first + maxWait - now));
		}
		timeout = setTimeout(later, delay);
		if (callNow) func.apply(context, args);
	}
}

export function is_in_bounds(object, bounds) {
	var C = object, B = bounds;
	if (C.left >= B.left && C.left <= B.left + B.width) {
		if (C.top >= B.top && C.top <= B.top + B.height) {
			return true;
		}
	}
	return false;
}

export function isInViewport(element, ofElement) {
	var rect = element.getBoundingClientRect();
	return rect.top >= 0 && rect.left >= 0 && rect.bottom <= ofElement.height && rect.right <= ofElement.width;
}

export function stringHashcode(string) : number {
	var hash = 0;
	for (var i = 0; i < string.length; i++) {
		var code = string.charCodeAt(i);
		hash = ((hash << 5) - hash) + code;
		hash = hash & hash; // Convert to 32bit integer
	}
	return hash;
}

export function timeAgo(at : number, now = Date.now()) : string {
	const s = Math.max(0, Math.round((now - at) / 1000));
	if (s < 45) return "just now";
	const m = Math.round(s / 60);
	if (m < 60) return maybePluralize(m, "minute") + " ago";
	const h = Math.round(m / 60);
	if (h < 24) return maybePluralize(h, "hour") + " ago";
	const d = Math.round(h / 24);
	if (d === 1) return "yesterday";
	if (d < 7) return maybePluralize(d, "day") + " ago";
	const w = Math.round(d / 7);
	if (w < 5) return maybePluralize(w, "week") + " ago";
	const mo = Math.round(d / 30.44);
	if (mo < 12) return maybePluralize(mo, "month") + " ago";
	const y = Math.round(d / 365.25);
	return (y === 1 ? "a year" : y + " years") + " ago";
}

export function maybePluralize(count, noun, suffix = 's') {
	return `${count} ${noun}${count !== 1 ? suffix : ''}`;
}

// JSON.parse, or undefined when the text is not JSON (an old value that went
// bad must not stop the rest of a migration)
export function parseJsonOr(text : string) : unknown {
	try {
		return JSON.parse(text);
	} catch (e) {
		return undefined;
	}
}

export function toBoolean(str) {
	if (typeof str === "undefined" || str === null) {
		return false;
	} else if (typeof str === "string") {
		switch (str.toLowerCase()) {
			case "false":
			case "no":
			case "0":
			case "":
				return false;
			default:
				return true;
		}
	} else if (typeof str === "number") {
		return str !== 0;
	} else {
		return true;
	}
}