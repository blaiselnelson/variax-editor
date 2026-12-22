/** Request-and-reply conversation with the guitar over any byte transport. */
import { assertReadOnly, assertStore } from "../protocol/guard";
import type { Request } from "../protocol/messages";
import { SysexParser } from "../protocol/sysex-parser";

/** A raw byte pipe: the real USB interface, or the simulated guitar. */
export interface Transport {
  readonly simulated: boolean;
  write(data: Uint8Array): Promise<void>;
  /** Waits for the next bytes. Rejects once the transport is closed or unplugged. */
  read(): Promise<Uint8Array>;
  close(): Promise<void>;
}

export type TrafficLog = (direction: "out" | "in", message: Uint8Array) => void;

export class NoReplyError extends Error {
  readonly request: string;
  constructor(request: string) {
    super(`No reply to "${request}"`);
    this.request = request;
  }
}

interface Waiter {
  offer(message: Uint8Array): void;
  fail(error: Error): void;
}

export class Link {
  readonly simulated: boolean;
  private readonly transport: Transport;
  private readonly log: TrafficLog;
  private readonly parser = new SysexParser();
  private waiter: Waiter | null = null;
  private failure: Error | null = null;

  constructor(transport: Transport, log: TrafficLog = () => {}) {
    this.transport = transport;
    this.simulated = transport.simulated;
    this.log = log;
    void this.receive();
  }

  /** Send a read-only message that has no reply. */
  async send(message: Uint8Array): Promise<void> {
    assertReadOnly(message);
    await this.transmit(message);
  }

  /** Send a read-only request and wait for its reply. One at a time. */
  async request<T>(request: Request<T>, timeoutMs: number): Promise<T> {
    assertReadOnly(request.bytes);
    return this.exchange(request, timeoutMs);
  }

  /** Send a message that changes the guitar, limited to storing presets in the given slots. */
  async requestStore<T>(request: Request<T>, timeoutMs: number, slots: readonly number[]): Promise<T> {
    assertStore(request.bytes, slots);
    return this.exchange(request, timeoutMs);
  }

  /** The only place that writes to the guitar. Callers must have checked the message. */
  private async transmit(message: Uint8Array): Promise<void> {
    if (this.failure) throw this.failure;
    this.log("out", message);
    await this.transport.write(message);
  }

  private async exchange<T>(request: Request<T>, timeoutMs: number): Promise<T> {
    if (this.waiter) throw new Error("Another request is still waiting for its reply");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reply = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => reject(new NoReplyError(request.name)), timeoutMs);
      this.waiter = {
        offer(message) {
          const parsed = request.parse(message);
          if (parsed !== null) resolve(parsed);
        },
        fail: reject,
      };
    });
    try {
      // Watch both, so a reply that fails while the send is stuck is not lost.
      const [, value] = await Promise.all([this.transmit(request.bytes), reply]);
      return value;
    } finally {
      clearTimeout(timer);
      this.waiter = null;
    }
  }

  async close(): Promise<void> {
    this.failure ??= new Error("The connection is closed");
    await this.transport.close();
  }

  private async receive(): Promise<void> {
    try {
      while (!this.failure) {
        for (const message of this.parser.feed(await this.transport.read())) {
          this.log("in", message);
          this.waiter?.offer(message);
        }
      }
    } catch (error) {
      this.failure ??= error instanceof Error ? error : new Error(String(error));
      this.waiter?.fail(this.failure);
    }
  }
}
