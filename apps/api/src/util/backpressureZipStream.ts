/* eslint-disable promise/prefer-await-to-callbacks */

import type { WriteStream } from 'node:fs';
import type { FlateError, ZipDeflate, ZipPassThrough } from 'fflate';

export function backpressureZipStream(
	zipDeflate: ZipDeflate | ZipPassThrough,
	writeStream: WriteStream,
	cb: (shouldApplyBackpressure: boolean) => void,
) {
	// Internal backpressure (for when AsyncZipDeflate is slow)
	const backpressureThreshold = 65_536;
	const backpressure: number[] = [];
	let backpressureBytes = 0;
	let applyOutputBackpressure = false;
	const runCb = () => {
		cb(applyOutputBackpressure || backpressureBytes > backpressureThreshold);
	};
	const push = zipDeflate.push.bind(zipDeflate);
	zipDeflate.push = (dat, final) => {
		backpressure.push(dat.length);
		backpressureBytes += dat.length;
		runCb();
		push.call(zipDeflate, dat, final);
	};

	let ondata = zipDeflate.ondata;
	const ondataPatched = (err: FlateError | null, dat: Uint8Array<ArrayBuffer>, final: boolean) => {
		ondata.call(zipDeflate, err, dat, final);
		backpressureBytes -= backpressure.shift() ?? 0;
		runCb();
	};

	// @ts-expect-error: ondata might not be here if called too early
	if (ondata) {
		zipDeflate.ondata = ondataPatched;
	} else {
		Object.defineProperty(zipDeflate, 'ondata', {
			get: () => ondataPatched,
			set: (cb) => (ondata = cb),
		});
	}

	const write = writeStream.write.bind(writeStream);
	writeStream.write = (data) => {
		// @ts-expect-error: third argument is not defined in the WriteStream type
		const outputNotFull = write.call(writeStream, data);
		applyOutputBackpressure = !outputNotFull;
		runCb();
		return outputNotFull;
	};

	writeStream.on('drain', () => {
		applyOutputBackpressure = false;
		runCb();
	});
}
