/**
 * Web APIs the chat transport relies on and jsdom does not implement.
 *
 * `streamChat` is written against the platform (`fetch` streams, `TextEncoder`,
 * `Response`), not against a Node polyfill, so the tests supply the same globals
 * a browser has instead of the code growing a "test mode" branch.
 *
 * This file is a module (`export {}` at the end) on purpose: a script would
 * redeclare the globals the TypeScript DOM lib already declares.
 */

import { Blob as NodeBlob } from 'node:buffer';
import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import {
  ReadableStream as NodeReadableStream,
  TransformStream as NodeTransformStream,
  WritableStream as NodeWritableStream,
} from 'node:stream/web';

type Globals = Record<string, unknown>;

const globals = globalThis as unknown as Globals;

function define(name: string, value: unknown): void {
  if (globals[name] === undefined) {
    globals[name] = value;
  }
}

define('TextEncoder', NodeTextEncoder);
define('TextDecoder', NodeTextDecoder);
define('ReadableStream', NodeReadableStream);
define('TransformStream', NodeTransformStream);
define('WritableStream', NodeWritableStream);
define('Blob', NodeBlob);

/**
 * A minimal `Response`.
 *
 * The transport only reads `ok`, `status`, `headers.get`, `body` and `text()`, so
 * a small implementation is enough and keeps the tests independent of an undici
 * version. It deliberately does not try to be a full `Response`.
 */
class TestHeaders {
  private readonly map: Map<string, string>;

  constructor(init: Record<string, string> = {}) {
    this.map = new Map(Object.entries(init).map(([key, value]) => [key.toLowerCase(), value]));
  }

  get(name: string): string | null {
    return this.map.get(String(name).toLowerCase()) ?? null;
  }
}

class TestResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: TestHeaders;
  readonly body: ReadableStream<Uint8Array> | undefined;
  private readonly textBody: string | undefined;

  constructor(
    body?: string | ReadableStream<Uint8Array>,
    init: { status?: number; headers?: Record<string, string> } = {}
  ) {
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.headers = new TestHeaders(init.headers);
    this.body = typeof body === 'string' ? undefined : body;
    this.textBody = typeof body === 'string' ? body : undefined;
  }

  async text(): Promise<string> {
    if (this.textBody !== undefined) {
      return this.textBody;
    }

    if (!this.body) {
      return '';
    }

    const reader = this.body.getReader();
    const decoder = new TextDecoder();
    let result = '';

    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      result += decoder.decode(value, { stream: true });
    }

    return result + decoder.decode();
  }

  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }
}

define('Response', TestResponse);

// The harness uses `crypto.subtle` for the export manifest; unrelated suites
// would otherwise fail for the wrong reason.
define('crypto', require('node:crypto').webcrypto);

export {};
