// ---------------------------------------------------------------------------
// parts.js - "Shop parts" links. For a trouble code or a bad reading, this
// lists the parts most often behind it and makes plain search links at a
// few big US parts stores. No affiliate tags, no tracking: just a search.
//
// These are the USUAL suspects, not a diagnosis. Check the cheap things
// first (gas cap, a loose hose, cleaning a sensor) and make sure a part
// fits your exact car before buying.
//
// RockAuto has no simple "search by words" link, so Google Shopping is
// included: it shows RockAuto, Advance Auto Parts and others too.
// ---------------------------------------------------------------------------

// Parts for each cause group in dtc-codes.js.
const BY_CAUSE = {
  misfire: ['Spark plugs', 'Ignition coil', 'Fuel injector'],
  lean: ['Vacuum hose', 'Mass air flow sensor', 'Intake manifold gasket', 'Fuel pump'],
  rich: ['Fuel injector', 'Oxygen sensor', 'Engine air filter', 'Fuel pressure regulator'],
  catalyst: ['Catalytic converter', 'Downstream oxygen sensor'],
  evapSmall: ['Gas cap', 'EVAP purge valve', 'EVAP vent valve'],
  evapLarge: ['Gas cap', 'EVAP purge valve'],
  evapElectric: ['EVAP purge valve', 'EVAP vent valve'],
  o2heater: ['Oxygen sensor'],
  o2sensor: ['Oxygen sensor'],
  maf: ['Mass air flow sensor', 'MAF sensor cleaner', 'Air intake hose'],
  map: ['MAP sensor', 'Vacuum hose'],
  thermostat: ['Thermostat', 'Coolant temperature sensor'],
  overheat: ['Thermostat', 'Radiator fan', 'Water pump', 'Engine coolant'],
  tps: ['Throttle position sensor', 'Throttle body cleaner'],
  camTiming: ['Engine oil and filter', 'VVT solenoid', 'Timing chain kit'],
  crankCam: ['Crankshaft position sensor', 'Camshaft position sensor'],
  knock: ['Knock sensor'],
  egr: ['EGR valve', 'EGR valve gasket'],
  secondaryAir: ['Secondary air injection pump', 'Secondary air check valve'],
  injector: ['Fuel injector'],
  coil: ['Ignition coil'],
  fuelPressure: ['Fuel pump', 'Fuel filter', 'Fuel pressure sensor'],
  turbo: ['Turbo boost hose', 'Wastegate actuator', 'Boost pressure sensor'],
  speed: ['Vehicle speed sensor'],
  idle: ['Throttle body cleaner', 'Idle air control valve'],
  oilPressure: ['Engine oil', 'Oil pressure sensor'],
  charging: ['Car battery', 'Alternator', 'Battery terminal'],
  transmission: ['Transmission fluid', 'Transmission shift solenoid'],
  transSensor: ['Transmission speed sensor', 'Transmission fluid'],
  fuelLevel: ['Fuel level sending unit'],
  dpf: ['DPF pressure sensor', 'Diesel particulate filter'],
  fan: ['Radiator fan motor', 'Radiator fan relay'],
  glowPlug: ['Glow plug', 'Glow plug control module'],
  // computer, network, general: no parts list, a shop should test first
};

// A few codes need a more exact part than their cause group.
const BY_CODE = [
  [/^P011[0-3]$/, ['Intake air temperature sensor']],
  [/^P011[5-8]$/, ['Coolant temperature sensor']],
  [/^P012[0-3]$|^P022[0-3]$/, ['Throttle position sensor']],
  [/^P0128$|^P0125$/, ['Thermostat', 'Coolant temperature sensor']],
  [/^P03(2[5-9]|30)$/, ['Knock sensor']],
  [/^P033[5-9]$/, ['Crankshaft position sensor']],
  [/^P034[0-5]$|^P0365$/, ['Camshaft position sensor']],
  [/^P035\d$/, ['Ignition coil']],
  [/^P020\d$/, ['Fuel injector']],
  [/^P045[57]$/, ['Gas cap', 'EVAP purge valve']],
  [/^P046[0-3]$/, ['Fuel level sending unit']],
  [/^P050[01]$/, ['Vehicle speed sensor']],
  [/^P052[0-4]$/, ['Engine oil', 'Oil pressure sensor']],
];

// Parts for the Dashboard status tiles, used when a tile is yellow or red.
const BY_TILE = {
  battery: ['Car battery', 'Alternator'],
  coolant: BY_CAUSE.overheat,
  iat: ['Intake air temperature sensor'],
  ambient: ['Ambient air temperature sensor'],
  oil: ['Engine oil', 'Engine oil filter'],
  stft: BY_CAUSE.lean,
  ltft: BY_CAUSE.lean,
  o2front: ['Oxygen sensor'],
  o2rear: ['Catalytic converter', 'Downstream oxygen sensor'],
  maf: ['Mass air flow sensor', 'MAF sensor cleaner'],
  timing: ['Knock sensor', 'Fuel system cleaner'],
  cat: ['Spark plugs', 'Ignition coil'],
};

/** Likely parts for a trouble code. causeKey comes from dtc-codes.js. */
export function partsForCode(code, causeKey) {
  for (const [re, parts] of BY_CODE) if (re.test(code)) return parts;
  return BY_CAUSE[causeKey] ?? [];
}

/** Likely parts for a Dashboard tile that is yellow or red. */
export function partsForTile(tileId, value) {
  // Rich (negative trim) has different suspects than lean.
  if ((tileId === 'stft' || tileId === 'ltft') && value < 0) return BY_CAUSE.rich;
  return BY_TILE[tileId] ?? [];
}

// Stores and how to build a search link for each. Each gets the words to search.
export const STORES = [
  { name: 'Amazon', url: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}` },
  { name: 'AutoZone', url: (q) => `https://www.autozone.com/searchresult?searchText=${encodeURIComponent(q)}` },
  { name: "O'Reilly", url: (q) => `https://www.oreillyauto.com/search?q=${encodeURIComponent(q)}` },
  { name: 'Google Shopping', url: (q) => `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(q)}` },
];

/** The words to search: "2012 Honda Civic Ignition coil" when you've entered your car. */
export function searchText(part, car = '') {
  return `${car.trim()} ${part}`.trim();
}
