/**
 * Picks complete SysEx messages out of the raw MIDI bytes the interface sends.
 * Other MIDI (knob and selector reports) is dropped: nothing here uses it yet.
 */
export class SysexParser {
  private buffer: number[] | null = null;

  feed(data: Uint8Array): Uint8Array[] {
    const messages: Uint8Array[] = [];
    for (const byte of data) {
      if (byte >= 0xf8) continue; // real-time bytes may appear inside a SysEx
      if (byte === 0xf0) {
        this.buffer = [byte];
      } else if (byte === 0xf7) {
        if (this.buffer) messages.push(Uint8Array.from([...this.buffer, byte]));
        this.buffer = null;
      } else if (byte & 0x80) {
        this.buffer = null; // another message cut this one off
      } else {
        this.buffer?.push(byte);
      }
    }
    return messages;
  }
}
