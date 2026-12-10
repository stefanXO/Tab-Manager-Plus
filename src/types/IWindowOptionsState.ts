export interface IWindowOptionsState {
	name: string
	// Firefox, open windows: the "sessions" permission is not allowed yet, so the box offers it
	offerKeep?: boolean
}
