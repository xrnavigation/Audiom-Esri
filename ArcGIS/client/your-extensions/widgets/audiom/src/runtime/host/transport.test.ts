import { describe, expect, it, vi } from 'vitest';
import { CONTRACT_VERSION, ContractErrorCode } from './types';
import {
	CALL_TIMEOUT_MS,
	createRuntimeTransport,
	TRANSPORT_READY,
	type TransportPort,
} from './transport';

function port(): TransportPort & { messages: unknown[]; emit: (event: MessageEvent) => void } {
	const listeners = new Set<(event: MessageEvent) => void>();
	const messages: unknown[] = [];
	return {
		messages,
		postMessage(message) {
			messages.push(message);
		},
		addEventListener(_type, listener) {
			listeners.add(listener);
		},
		removeEventListener(_type, listener) {
			listeners.delete(listener);
		},
		emit(event) {
			for (const listener of listeners) listener(event);
		},
	};
}

function message(data: unknown, origin = 'https://host.example', source = parentSource): MessageEvent {
	return { data, origin, source } as MessageEvent;
}

const parentSource = { name: 'parent' } as unknown as MessageEventSource;

describe('runtime transport', () => {
	it('posts transportReady before a world exists and only to the host origin', () => {
		const parent = port();
		createRuntimeTransport({
			hostOrigin: 'https://host.example',
			parent,
			source: parentSource,
			config: { sessionId: 'session-1', instanceId: 'widget-1' },
		});
		expect(parent.messages).toEqual([
			{ kind: TRANSPORT_READY, contractVersion: CONTRACT_VERSION },
		]);
	});

	it('drops a mismatched origin or source and counts it', async () => {
		const parent = port();
		const transport = createRuntimeTransport({
			hostOrigin: 'https://host.example',
			parent,
			source: parentSource,
			config: { sessionId: 'session-1', instanceId: 'widget-1' },
		});
		parent.emit(message({ kind: 'call', requestId: '1', method: 'hello', args: [] }, 'https://evil.example'));
		parent.emit(message({ kind: 'call', requestId: '2', method: 'hello', args: [] }, 'https://host.example', {} as MessageEventSource));
		expect(transport.dropped).toBe(2);
		expect(parent.messages).toHaveLength(1);
	});

	it('answers hello and refuses an incompatible contract version', async () => {
		const parent = port();
		createRuntimeTransport({
			hostOrigin: 'https://host.example',
			parent,
			source: parentSource,
			config: { sessionId: 'session-1', instanceId: 'widget-1' },
		});
		parent.emit(
			message({
				kind: 'call',
				requestId: 'hello-1',
				method: 'hello',
				args: [
					{
						product: 'Experience Builder',
						version: '1.18',
						contractVersion: '2.0',
						capabilities: [],
					},
				],
			}),
		);
		await vi.waitFor(() => expect(parent.messages).toHaveLength(2));
		expect(parent.messages[1]).toMatchObject({
			kind: 'result',
			inReplyTo: 'hello-1',
			ok: false,
			error: { code: ContractErrorCode.IncompatibleVersion },
		});
	});

	it('rejects an oversized call with tooLarge', async () => {
		const parent = port();
		createRuntimeTransport({
			hostOrigin: 'https://host.example',
			parent,
			source: parentSource,
			config: { sessionId: 'session-1', instanceId: 'widget-1' },
		});
		parent.emit(
			message({
				kind: 'call',
				requestId: 'big',
				method: 'reportHostError',
				args: [{ code: 'invalid', message: 'x'.repeat(50_000_001) }],
			}),
		);
		await vi.waitFor(() => expect(parent.messages).toHaveLength(2));
		expect(parent.messages[1]).toMatchObject({
			ok: false,
			error: { code: ContractErrorCode.TooLarge },
		});
	});

	it('uses a 10 second call timeout', () => {
		expect(CALL_TIMEOUT_MS).toBe(10_000);
	});
});
