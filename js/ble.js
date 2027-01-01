// ---------------------------------------------------------------------------
// ble.js - talks to a Bluetooth Low Energy (BLE) OBD2 adapter such as the
// Veepeak OBDCheck BLE, using the browser's Web Bluetooth feature.
//
// A BLE adapter is like a tiny serial cable over the air:
//   - we WRITE text commands to one "characteristic" (a mailbox)
//   - the adapter sends replies back on another characteristic ("notify")
//   - every reply ends with a ">" prompt, which means "ready for more"
//
// Works in Chrome or Edge on Windows, and Chrome on Android.
// On iPhone/iPad, Safari and Chrome don't support Web Bluetooth; the Bluefy app does.
// ---------------------------------------------------------------------------

// Bluetooth "service" IDs used by common ELM327 BLE adapters.
// Veepeak OBDCheck BLE uses FFF0 (notify on FFF1, write on FFF2).
const KNOWN_SERVICES = [
  0xfff0,                                  // Veepeak and many clones
  0xffe0,                                  // HM-10 style clones (FFE1 does both)
  0x18f0,                                  // Vgate iCar / vLinker
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',  // some vLinker / OBDLink style adapters
];

// Names adapters often advertise, used to filter the Bluetooth picker.
const NAME_PREFIXES = ['VEEPEAK', 'Veepeak', 'OBD', 'Obd', 'obd', 'ELM', 'Vgate', 'vLink', 'V-LINK',
  'IOS-Vlink', 'Android-Vlink', 'KONNWEI', 'OBDII', 'BLE', 'Carista'];

export function webBluetoothAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BleTransport {
  constructor() {
    this.device = null;
    this.rx = null;          // characteristic we get replies on
    this.tx = null;          // characteristic we write commands to
    this.buffer = '';        // text received so far
    this.waiter = null;      // resolves when ">" arrives
    this.queue = Promise.resolve(); // makes commands run one at a time
    this.onDisconnect = null;
    this.log = [];           // last messages, handy for troubleshooting
  }

  /**
   * Show the browser's Bluetooth picker and connect to the chosen adapter.
   * @param {boolean} showAll  true = list every Bluetooth device, not just likely adapters
   */
  async connect(showAll = false) {
    if (!webBluetoothAvailable()) {
      throw new Error('This browser has no Bluetooth support. Use Chrome or Edge on Windows, Chrome on Android, or the Bluefy app on iPhone.');
    }
    const options = showAll
      ? { acceptAllDevices: true, optionalServices: KNOWN_SERVICES }
      : {
          filters: [
            ...KNOWN_SERVICES.map((s) => ({ services: [s] })),
            ...NAME_PREFIXES.map((n) => ({ namePrefix: n })),
          ],
          optionalServices: KNOWN_SERVICES,
        };
    this.device = await navigator.bluetooth.requestDevice(options);
    this.device.addEventListener('gattserverdisconnected', () => {
      this.addLog('! Bluetooth disconnected');
      if (this.onDisconnect) this.onDisconnect();
    });

    const server = await this.device.gatt.connect();
    await this.findCharacteristics(server);
    await this.rx.startNotifications();
    this.rx.addEventListener('characteristicvaluechanged', (e) => this.onData(e.target.value));
    this.addLog(`Connected to ${this.device.name || 'adapter'}`);
    return this.device.name || 'OBD adapter';
  }

  /** Find the "write" and "notify" characteristics on the adapter. */
  async findCharacteristics(server) {
    let services = [];
    try {
      services = await server.getPrimaryServices();
    } catch {
      // Some browsers only allow asking for services one by one.
      for (const id of KNOWN_SERVICES) {
        try { services.push(await server.getPrimaryService(id)); } catch { /* not on this adapter */ }
      }
    }
    for (const service of services) {
      let chars = [];
      try { chars = await service.getCharacteristics(); } catch { continue; }
      const notify = chars.find((c) => c.properties.notify || c.properties.indicate);
      const write = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (notify && write) {
        this.rx = notify;
        this.tx = write;
        this.addLog(`Using service ${service.uuid}`);
        return;
      }
    }
    throw new Error('Connected, but this does not look like an OBD2 adapter (no serial service found).');
  }

  onData(dataView) {
    const text = new TextDecoder().decode(dataView.buffer);
    this.buffer += text;
    if (this.buffer.includes('>') && this.waiter) {
      const done = this.waiter;
      this.waiter = null;
      done();
    }
  }

  /**
   * Send one command and wait for the full reply (everything up to ">").
   * Commands are queued so two never overlap.
   */
  send(command, timeoutMs = 4000) {
    const run = async () => {
      this.buffer = '';
      const gotPrompt = new Promise((resolve) => { this.waiter = resolve; });
      const bytes = new TextEncoder().encode(command + '\r');
      // BLE packets are small, so send in 20-byte pieces.
      for (let i = 0; i < bytes.length; i += 20) {
        const chunk = bytes.slice(i, i + 20);
        // Some browsers (like Bluefy on iPhone) only have the older writeValue().
        if (this.tx.properties.writeWithoutResponse && this.tx.writeValueWithoutResponse) await this.tx.writeValueWithoutResponse(chunk);
        else if (this.tx.writeValueWithResponse) await this.tx.writeValueWithResponse(chunk);
        else await this.tx.writeValue(chunk);
      }
      const timedOut = await Promise.race([gotPrompt.then(() => false), sleep(timeoutMs).then(() => true)]);
      this.waiter = null;
      const reply = this.buffer.replace(/>/g, '');
      this.addLog(`> ${command}`);
      this.addLog(`< ${reply.replace(/[\r\n]+/g, ' | ').trim()}${timedOut ? ' (timed out)' : ''}`);
      if (timedOut && !reply.trim()) throw new Error(`No answer from the adapter to "${command}"`);
      return reply;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  addLog(line) {
    this.log.push(`${new Date().toLocaleTimeString()}  ${line}`);
    if (this.log.length > 300) this.log.shift();
  }

  async disconnect() {
    try { if (this.device?.gatt?.connected) this.device.gatt.disconnect(); } catch { /* ignore */ }
  }
}
