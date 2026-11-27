import { EventEmitter } from 'node:events';
import { ulid } from 'ulid';

type ServerEventMap = {
	'file.postProcessing.completed': { uuid: string; identifier: string; filename: string };
	'file.postProcessing.failed': { uuid: string; identifier: string; filename: string };
	'upload.session.assembling': { sessionUuid: string };
	'upload.session.completed': { sessionUuid: string; fileUuid: string; identifier: string; filename: string };
	'upload.session.failed': { sessionUuid: string; error: string };
};

type ServerEventType = keyof ServerEventMap;

type ServerEvent<EventType extends ServerEventType = ServerEventType> = {
	id: string;
	type: EventType;
	data: ServerEventMap[EventType];
};

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

export function emitServerEvent<EventType extends ServerEventType>(
	userId: number,
	type: EventType,
	data: ServerEventMap[EventType],
) {
	const event: ServerEvent<EventType> = { id: ulid(), type, data };
	emitter.emit(`user:${userId}`, event);
}

export function onServerEvent(userId: number, listener: (event: ServerEvent) => void) {
	emitter.on(`user:${userId}`, listener);
	return () => {
		emitter.off(`user:${userId}`, listener);
	};
}

export type { ServerEvent, ServerEventMap, ServerEventType };

export function notifyUserAccessChanged(userId: number) {
	emitter.emit(`access:${userId}`);
}
export function onUserAccessChanged(userId: number, listener: () => void) {
	emitter.on(`access:${userId}`, listener);
	return () => {
		emitter.off(`access:${userId}`, listener);
	};
}
