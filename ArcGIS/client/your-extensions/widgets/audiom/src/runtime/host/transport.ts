import { contractError } from './errors';
import {
	createInProcessRuntime,
	type InProcessRuntime,
	type InProcessRuntimeConfig,
} from './factory';
import type { RuntimeHost } from './types';
import {
	CONTRACT_VERSION,
	ContractErrorCode,
	type ContractError,
} from './types';
import { assertPlainData, copyPayload, payloadBytes } from './validate';

export const TRANSPORT_READY = 'transportReady';
export const CALL_TIMEOUT_MS = 10_000;

const HOST_CALLS = [
	'hello',
	'describeSource',
	'replaceSources',
	'setEffectiveState',
	'setHostSelection',
	'openFeatureContent',
	'restoreAvatar',
	'focusRuntime',
	'setHostLifecycle',
	'reportHostError',
	'dispose',
] as const;

export type HostCallName = (typeof HOST_CALLS)[number];

export interface TransportCall {
	kind: 'call';
	requestId: string;
	method: HostCallName;
	args: unknown[];
	sessionId?: string;
	hostViewGeneration?: number;
	sequence?: number;
}

export interface TransportResult {
	kind: 'result';
	requestId: string;
	inReplyTo: string;
	ok: boolean;
	result?: unknown;
	error?: ContractError;
}

export interface TransportEvent {
	kind: 'event';
	method: string;
	args: unknown[];
	sessionId: string;
	sequence: number;
}

export interface TransportReady {
	kind: typeof TRANSPORT_READY;
	contractVersion: string;
}

export type TransportMessage =
	| TransportCall
	| TransportResult
	| TransportEvent
	| TransportReady;

export interface TransportPort {
	postMessage(message: unknown, targetOrigin: string): void;
	addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
	removeEventListener(
		type: 'message',
		listener: (event: MessageEvent) => void,
	): void;
}

export interface RuntimeTransportOptions {
	hostOrigin: string;
	parent: TransportPort;
	source: MessageEventSource | null;
	config: InProcessRuntimeConfig;
	now?: () => number;
}

export interface RuntimeTransport {
	readonly dropped: number;
	readonly sessionId: string;
	readonly runtime: InProcessRuntime;
	dispose(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHostCall(value: string): value is HostCallName {
	return (HOST_CALLS as readonly string[]).includes(value);
}

function errorPayload(error: unknown): ContractError {
	if (isRecord(error) && typeof error.code === 'string') {
		return {
			code: error.code as ContractErrorCode,
			message: typeof error.message === 'string' ? error.message : error.code,
			currentRevision:
				typeof error.currentRevision === 'number'
					? error.currentRevision
					: undefined,
		};
	}
	return {
		code: ContractErrorCode.Invalid,
		message: error instanceof Error ? error.message : 'request failed',
	};
}

export function createRuntimeTransport(
	options: RuntimeTransportOptions,
): RuntimeTransport {
	let dropped = 0;
	let runtimeSequence = 0;
	const pending = new Map<string, (error: ContractError) => void>();
	const runtime = createInProcessRuntime(options.config, eventHost());

	function eventHost(): RuntimeHost {
		return {
			onAvatarChanged: (state) => emit('onAvatarChanged', [state]),
			requestSelection: (op, keys, baseRevision) =>
				callParent('requestSelection', [op, keys, baseRevision]),
			requestViewpoint: (viewpoint) =>
				callParent('requestViewpoint', [viewpoint]),
			requestHostFocus: (target) => callParent('requestHostFocus', [target]),
			onFocusChanged: (within) => emit('onFocusChanged', [within]),
			onActivationRequired: (kind) => emit('onActivationRequired', [kind]),
			onFeatureEntered: (keys) => emit('onFeatureEntered', [keys]),
			onFeatureExited: (keys) => emit('onFeatureExited', [keys]),
			onRuntimeStatus: (status) => emit('onRuntimeStatus', [status]),
			onRuntimeError: (error) => emit('onRuntimeError', [error]),
		};
	}

	function emit(method: string, args: unknown[]) {
		runtimeSequence += 1;
		post({
			kind: 'event',
			method,
			args: copyPayload(args),
			sessionId: options.config.sessionId,
			sequence: runtimeSequence,
		});
		return Promise.resolve({ applied: true as const, revision: 0 });
	}

	function callParent<T>(method: string, args: unknown[]): Promise<T> {
		runtimeSequence += 1;
		const requestId = `${options.config.sessionId}:${runtimeSequence}`;
		post({
			kind: 'call',
			requestId,
			method: method as HostCallName,
			args: copyPayload(args),
			sessionId: options.config.sessionId,
			sequence: runtimeSequence,
		});
		return new Promise<T>((_resolve, reject) => {
			const timer = setTimeout(() => {
				pending.delete(requestId);
				reject(
					contractError(ContractErrorCode.Timeout, `${method} timed out`),
				);
			}, CALL_TIMEOUT_MS);
			pending.set(requestId, (error) => {
				clearTimeout(timer);
				reject(error);
			});
		});
	}

	function post(message: TransportMessage): void {
		payloadBytes(message);
		options.parent.postMessage(copyPayload(message), options.hostOrigin);
	}

	function rejectOutstanding(reason: ContractError): void {
		for (const reject of pending.values()) reject(reason);
		pending.clear();
	}

	function onMessage(event: MessageEvent): void {
		if (event.origin !== options.hostOrigin || event.source !== options.source) {
			dropped += 1;
			return;
		}
		if (!isRecord(event.data) || event.data.kind !== 'call') {
			dropped += 1;
			return;
		}
		const requestId = event.data.requestId;
		const method = event.data.method;
		const args = event.data.args;
		if (
			typeof requestId !== 'string' ||
			typeof method !== 'string' ||
			!isHostCall(method) ||
			!Array.isArray(args)
		) {
			dropped += 1;
			return;
		}
		void answer(requestId, method, args);
	}

	async function answer(
		requestId: string,
		method: HostCallName,
		args: unknown[],
	): Promise<void> {
		try {
			assertPlainData(args, method);
			const result = await (
				runtime[method] as (...values: unknown[]) => Promise<unknown>
			)(...args);
			post({
				kind: 'result',
				requestId,
				inReplyTo: requestId,
				ok: true,
				result,
			});
		} catch (error) {
			post({
				kind: 'result',
				requestId,
				inReplyTo: requestId,
				ok: false,
				error: errorPayload(error),
			});
		}
	}

	options.parent.addEventListener('message', onMessage);
	options.parent.postMessage(
		{
			kind: TRANSPORT_READY,
			contractVersion: CONTRACT_VERSION,
		} satisfies TransportReady,
		options.hostOrigin,
	);

	return {
		get dropped() {
			return dropped;
		},
		sessionId: options.config.sessionId,
		runtime,
		dispose() {
			options.parent.removeEventListener('message', onMessage);
			rejectOutstanding(
				contractError(ContractErrorCode.SessionReset, 'session reset'),
			);
		},
	};
}
