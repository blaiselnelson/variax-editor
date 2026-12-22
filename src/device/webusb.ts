/**
 * The Line 6 Variax USB Interface through the browser's WebUSB. It is a
 * vendor-specific device that carries plain MIDI bytes, so it never appears
 * as a MIDI port and needs no Line 6 driver.
 */
import type { Transport } from "./link";

const VENDOR_ID = 0x0e41;
const PRODUCT_ID = 0x534d;
const INTERFACE = 0;
const ALTERNATE = 1; // the setting that has the endpoints
const ENDPOINT_OUT = 1;
const ENDPOINT_IN = 2; // address 0x82
const PACKET_SIZE = 32;
/** Reads kept waiting at once, so packets don't pile up between them. */
const QUEUED_READS = 8;

export function webUsbAvailable(): boolean {
  return "usb" in navigator;
}

/** Shows the browser's device picker. Must be called from a click. */
export async function openVariaxInterface(): Promise<Transport> {
  const device = await navigator.usb.requestDevice({
    filters: [{ vendorId: VENDOR_ID, productId: PRODUCT_ID }],
  });
  await device.open();
  try {
    // Setting an already active configuration again can reset the device on macOS.
    if (!device.configuration) await device.selectConfiguration(1);
    await device.claimInterface(INTERFACE);
    await device.selectAlternateInterface(INTERFACE, ALTERNATE);
  } catch (cause) {
    await device.close().catch(() => {});
    throw new Error(
      "The interface is in use by another program. Quit Workbench HD, Line 6 Central and Line 6 Monkey, then try again.",
      { cause },
    );
  }

  const pending: Promise<USBInTransferResult>[] = [];
  const queueRead = () => {
    const read = device.transferIn(ENDPOINT_IN, PACKET_SIZE);
    read.catch(() => {}); // reported when its turn comes in read()
    pending.push(read);
  };

  return {
    simulated: false,
    async write(data) {
      for (let i = 0; i < data.length; i += PACKET_SIZE) {
        const result = await device.transferOut(ENDPOINT_OUT, data.slice(i, i + PACKET_SIZE));
        if (result.status !== "ok") throw new Error(`USB write failed (${result.status})`);
      }
    },
    async read() {
      while (pending.length < QUEUED_READS) queueRead();
      const result = await pending.shift()!;
      if (result.status !== "ok") throw new Error(`USB read failed (${result.status})`);
      const { data } = result;
      return data ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array();
    },
    close: () => device.close(),
  };
}
