export const formatBytes = (bytes: number, decimals = 2) => {
	let decimals_ = decimals;
	if (bytes === 0) return '0 Bytes';

	// If the size is MB add a decimal point
	if (bytes >= 1000000) {
		decimals_ = 1;
	}

	const k = 1000;
	const dm = decimals_ < 0 ? 0 : decimals_;
	const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];

	const i = Math.floor(Math.log(bytes) / Math.log(k));

	return `${Number.parseFloat((bytes / k ** i).toFixed(dm))} ${sizes[i]}`;
};
