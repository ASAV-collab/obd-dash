// ---------------------------------------------------------------------------
// extras.js - MANUFACTURER-SPECIFIC data (door locks, doors ajar, windows,
// tire pressures, transmission temperature, and so on).
//
// READ THIS FIRST (the honest part):
//   Standard OBD2 only covers engine and emissions data. Door and lock
//   status is NOT a standard OBD2 value. Each car brand stores it in its own
//   module (usually the Body Control Module, "BCM") with its own request
//   codes, and on many cars that module sits on a separate network the
//   OBD2 port doesn't connect to. So there is no single request that works
//   on every car, and an ELM327 adapter can't reach it on many cars.
//
//   What CAN work: on some 11-bit CAN cars (most 2008+), you can read a
//   module's data with a "mode 22" request if you know, for YOUR exact
//   make, model and year:
//     - the module's address ("header"), e.g. 7E0 for the engine computer
//     - the request, e.g. "22F40C" (mode 22 + a 2-byte data identifier)
//     - how to decode the answer bytes
//   People find these in brand-specific tools and their communities
//   (for example FORScan for Ford/Mazda, or published "custom PID" lists
//   for apps like Torque Pro and Car Scanner). Test one value at a time.
//
//   This app only sends READ requests (mode 21 or 22). It refuses anything
//   that could write to a module.
//
// HOW TO ADD YOUR CAR:
//   Copy the template at the bottom of PROFILES, fill in header, request
//   and decode for each value, and reload the app. The Extras page will
//   show a "Read" button for it.
// ---------------------------------------------------------------------------

export const PROFILES = [
  {
    id: 'demo-doors',
    name: 'Doors and locks (demo only)',
    demoOnly: true,   // only shown in Demo mode: these are FAKE values
    note: 'Fake data to show how this page looks. Real door data needs the exact request codes for your car (see the notes in js/extras.js).',
    items: [
      { label: 'Driver door', demo: () => (Math.floor(Date.now() / 8000) % 3 === 0 ? 'Open' : 'Closed') },
      { label: 'Passenger door', demo: () => 'Closed' },
      { label: 'Rear left door', demo: () => 'Closed' },
      { label: 'Rear right door', demo: () => 'Closed' },
      { label: 'Trunk / liftgate', demo: () => 'Closed' },
      { label: 'Locks', demo: () => (Math.floor(Date.now() / 8000) % 3 === 0 ? 'Unlocked' : 'Locked') },
    ],
  },

  // ----------------------------------------------------------------------
  // TEMPLATE: copy this block, remove the // at the start of each line,
  // and replace the ??? parts with values for your exact car.
  // ----------------------------------------------------------------------
  // {
  //   id: 'my-car',
  //   name: 'My car (2015 Example Model)',
  //   note: 'Values from <where you found them>. Tested on my car.',
  //   items: [
  //     {
  //       label: 'Driver door',
  //       header: '???',          // module address, like '726'
  //       request: '22????',      // mode 22 + data identifier
  //       // bytes = the answer without the first 3 bytes (62 + the 2 ID bytes)
  //       decode: (bytes) => (bytes[0] & 0x01 ? 'Open' : 'Closed'),
  //     },
  //   ],
  // },
];

/**
 * Read one extras item. Returns text to show.
 * @param {object} item     an entry from a profile's items
 * @param {object} car      ObdCar or DemoCar
 * @param {boolean} demo    true in Demo mode
 */
export async function readExtra(item, car, demo) {
  if (item.demo) {
    if (!demo) return 'Demo only';
    return item.demo();
  }
  const msgs = await car.readCustom(item.header, item.request);
  const positive = 0x40 + parseInt(item.request.slice(0, 2), 16);  // 0x62 for mode 22
  const msg = msgs.find((m) => m[0] === positive);
  if (!msg) return 'No answer';
  const skip = item.request.startsWith('22') ? 3 : 2;              // service byte + ID bytes
  return String(item.decode(msg.slice(skip)));
}
