import { multistream, pino } from 'pino';
import pinoPretty from 'pino-pretty';
import { serializeRequest } from '@/util/requestLogging.ts';

export const logger =
	process.env.NODE_ENV === 'production'
		? pino({ level: process.env.LOG_LEVEL ?? 'info', serializers: { req: serializeRequest } })
		: pino(
				{ level: 'debug', serializers: { req: serializeRequest } },
				multistream([{ level: 'debug', stream: pinoPretty() }]),
			);
