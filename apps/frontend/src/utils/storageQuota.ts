export const quotaUnits = { MB: 1_000_000, GB: 1_000_000_000, TB: 1_000_000_000_000 } as const;
export type QuotaUnit = keyof typeof quotaUnits;
export type QuotaInput = { amount: string; unit: QuotaUnit; unlimited: boolean };

export function quotaInput(bytes: number): QuotaInput {
	if (bytes === -1) return { amount: '10', unit: 'GB', unlimited: true };
	const unit = bytes >= quotaUnits.TB ? 'TB' : bytes >= quotaUnits.GB ? 'GB' : 'MB';
	return { amount: String(bytes / quotaUnits[unit]), unit, unlimited: false };
}

export function quotaBytes(amount: string, unit: QuotaUnit, unlimited: boolean): number {
	if (unlimited) return -1;
	if (!amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) < 0)
		throw new Error('Enter a non-negative storage amount.');
	const bytes = Math.round(Number(amount) * quotaUnits[unit]);
	if (!Number.isSafeInteger(bytes)) throw new Error('This storage quota is too large.');
	return bytes;
}
