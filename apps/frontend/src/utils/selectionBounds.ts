export type SelectionBounds = {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
};

export function intersectsSelectionBounds(a: SelectionBounds, b: SelectionBounds) {
	return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
