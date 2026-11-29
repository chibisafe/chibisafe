import { SessionExpiredError } from '@/utils/sessionQueries';
// https://ianmitchell.dev/blog/the-best-way-to-write-react-forms

/**
 * The initial Action state
 */
export type InitialState = {
	data: undefined;
	errors: undefined;
	ok: undefined;
	redirect: undefined;
};

/**
 * Actions should generally return a Promise\<ActionResult<T>\>.
 * Their `initialState` should be `ActionResult<T>`.
 */
export type ActionResult<Type> = ErrorResult | InitialState | SuccessResult<Type>;

/**
 * Successful actions can return JSON of any shape under `data`.
 */
export type SuccessResult<Type> = {
	data: Type;
	errors: undefined;
	ok: true;
};

/**
 * An error response contains a root message or keyed field messages.
 */
export type ErrorData = Record<string, string | string[]>;

/**
 * An error response shape
 */
export type ErrorResult = {
	status?: 401;
	errors: ErrorData;
	ok: false;
};

/**
 * When using `useActionState`, this should be the initialState value
 */
export const initialState: InitialState = {
	ok: undefined,
	data: undefined,
	errors: undefined,
	redirect: undefined
};

/**
 * Formats and returns a successful action result value
 *
 * @param data - The JSON value the action wants to return
 * @returns A formatted successful action result value
 */
export function ok<Type>(data: Type): SuccessResult<Type> {
	return {
		ok: true,
		data,
		errors: undefined
	};
}

/**
 * Formats and returns an unsuccessful action result
 *
 * @param errors - An error object keyed of field or an error string
 * @returns A formatted action error value
 */

export function error(input: unknown): ErrorResult {
	if (input instanceof SessionExpiredError) return { ok: false, status: 401, errors: { root: input.message } };
	if (typeof input === 'string') {
		return { ok: false, errors: { root: input, error: input } };
	}

	if (input && typeof input === 'object' && !(input instanceof Error) && !Array.isArray(input)) {
		const errors: ErrorData = {};
		for (const [key, value] of Object.entries(input)) {
			if (typeof value === 'string' || (Array.isArray(value) && value.every(item => typeof item === 'string'))) {
				errors[key] = value;
			}
		}
		if (Object.keys(errors).length) return { ok: false, errors };
	}

	return { ok: false, errors: { root: 'Something went wrong. Please try again.' } };
}

export function isError<Type>(response: ActionResult<Type>): response is ErrorResult {
	return response.ok === false && 'errors' in response;
}

export function isSuccess<Type>(response: ActionResult<Type>): response is SuccessResult<Type> {
	return response.ok === true;
}

export function isFetchError(error: unknown): error is Error {
	return error instanceof TypeError && error.message === 'fetch failed';
}
