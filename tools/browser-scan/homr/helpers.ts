/**
 * Reads several staves of a page at once. WebAssembly without a cross-origin isolated page has one thread, so
 * Rehearsal starts a few more workers, each with its own copy of the models that run there, and shares the staves out.
 * With a graphics card they only decode; without one they also run the encoder and the segmentation. The answers are
 * the same as one worker gives. A helper that fails, such as for lack of memory, is dropped and its work done here.
 */
import type { Image } from './image.ts';
import type { Tensor } from './onnx.ts';
import { EncodedSymbol } from './transformer/vocabulary.ts';

export type HelperTask =
  | { kind: 'model'; name: 'segmentation' | 'encoder' | 'decoder'; bytes: Uint8Array; wasm?: string }
  | { kind: 'tile'; input: Float32Array }
  | { kind: 'staff'; image: Image }
  | { kind: 'decode'; context: Tensor };

export interface HelperWorker {
  postMessage(message: { type: 'help'; id: number; task: HelperTask }, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<HelperAnswer>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}
export type HelperAnswer = { id: number; value?: unknown; error?: string };

export class Helper {
  private waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private nextId = 1;
  failed = false;

  constructor(private worker: HelperWorker) {
    worker.addEventListener('message', ({ data }) => {
      const task = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.error === undefined) task?.resolve(data.value);
      else this.fail(data.error, task);
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault?.();
      this.fail(event.message);
    });
  }

  private fail(message: string, task?: { reject(error: Error): void }) {
    this.failed = true;
    this.worker.terminate();
    for (const { reject } of [...(task ? [task] : []), ...this.waiting.values()]) reject(new Error(message));
    this.waiting.clear();
  }

  private ask<T>(task: HelperTask, transfer: Transferable[] = []): Promise<T> {
    if (this.failed) return Promise.reject(new Error('The helper has stopped'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage({ type: 'help', id, task }, transfer);
    });
  }

  /** Gives it a copy of a model. */
  load(name: 'segmentation' | 'encoder' | 'decoder', source: Uint8Array, wasm?: string): Promise<void> {
    const bytes = source.slice();
    return this.ask<void>({ kind: 'model', name, bytes, wasm }, [bytes.buffer]);
  }

  tile = (input: Float32Array) => this.ask<Uint8Array>({ kind: 'tile', input });
  staff = async (image: Image) => symbolsOf(await this.ask<object[]>({ kind: 'staff', image }));
  decode = async (context: Tensor) => symbolsOf(await this.ask<object[]>({ kind: 'decode', context }));
}

/** Symbols lose their class on the way between workers. */
const symbolsOf = (plain: object[]) => plain.map((s) => Object.assign(Object.create(EncodedSymbol.prototype), s) as EncodedSymbol);

/**
 * Does numbered pieces of work with every helper and this worker at once. here does a piece in this worker, and any
 * that a helper failed at. Resolves when all are done.
 */
export async function shareOut(
  count: number,
  helpers: readonly Helper[],
  here: (index: number) => Promise<void>,
  there: (index: number, helper: Helper) => Promise<void>,
  /** Pieces each helper is given at a time: with 2, it never waits for a busy worker to hand it the next one. */
  atOnce = 1,
): Promise<void> {
  let next = 0;
  const again: number[] = [];
  const work = async (one: (index: number) => Promise<void>) => {
    while (next < count) await one(next++);
  };
  await Promise.all([
    ...helpers.filter((helper) => !helper.failed).flatMap((helper) => Array(atOnce).fill(helper) as Helper[]).map((helper) =>
      work(async (index) => {
        if (helper.failed) await here(index);
        else
          try {
            await there(index, helper);
          } catch (error) {
            if (!helper.failed) throw error;
            again.push(index);
          }
      }),
    ),
    work(here),
  ]);
  for (const index of again) await here(index);
}
