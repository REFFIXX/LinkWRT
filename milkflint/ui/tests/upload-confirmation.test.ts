import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { uploadBackup } from '../src/features/backup-reset/api.ts';
import { uploadImage } from '../src/features/upgrade/api.ts';
import { uploadFile } from '../src/lib/upload.ts';

const original = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
  else Object.defineProperty(globalThis, 'XMLHttpRequest', original);
});

function replyWith(body: string, status = 200): void {
  class RouterReply {
    upload = {};
    status = status;
    responseText = body;
    onload?: () => void;

    open(): void {
      // The response is supplied by the test.
    }

    send(): void {
      queueMicrotask(() => this.onload?.());
    }
  }
  Object.defineProperty(globalThis, 'XMLHttpRequest', { value: RouterReply, configurable: true });
}

const ignoreProgress = (): void => undefined;
const file = new File(['data'], 'sample');
for (const [label, send] of [
  ['backup', uploadBackup],
  ['firmware', (input: File) => uploadImage(input, ignoreProgress)],
] as const) {
  test(label + ' requires a complete upload before validation', async () => {
    replyWith('{"size":4}');
    await send(file);
    for (const body of ['{"size":3}', '{"size":5}', '{"size":null}', '{"size":"4"}', '{}', 'null', '', 'invalid']) {
      replyWith(body);
      await assert.rejects(send(file));
    }
    replyWith('{"size":0}');
    await assert.rejects(send(new File([], 'empty')));
    replyWith('{"failure":true,"message":"No space","size":4}');
    await assert.rejects(send(file), /No space/);
    replyWith('{"size":4}', 503);
    await assert.rejects(send(file), /503/);
  });
}

test('the package uploader keeps its existing response contract', async () => {
  replyWith('');
  await uploadFile('/tmp/test-package.apk', file, ignoreProgress);
});
