# OBD Dash

A digital dashboard and scan tool for your car that runs in the browser on your **Windows laptop** and your **Android phone**. It talks to a Bluetooth OBD2 adapter (made for the **Veepeak OBDCheck BLE**, and works with most ELM327 Bluetooth LE adapters).

It works offline after the first visit, and you can install it like an app.

## What it shows

| Screen | What you get |
|---|---|
| **Dashboard** | Big live gauges for RPM, speed, coolant temperature, throttle, engine load and boost/vacuum. Below them, **status tiles** that turn **green** (good), **yellow** (keep an eye on it), **red** (bad) or **blue** (still warming up): check engine light, battery, coolant, intake air, outside air, fuel level, oil temp, engine load, fuel trims, both oxygen sensors, air flow, timing, catalyst temp and more. Tap a tile to see what it means, the normal range and what a bad value could mean. Readings your car doesn't report are hidden. |
| **Codes** | Reads **stored**, **pending** and **permanent** trouble codes, grouped by type and by system (engine, body, chassis, network). Tap any code for a plain-English meaning, how serious it is, likely causes and what to do. Shows the **freeze frame** (what the engine was doing when the code was saved). **Clear codes** asks you to confirm first. |
| **Shop parts** | When a code or tile is bad, a **Shop parts** list shows the usual suspect parts with plain search links at Amazon, AutoZone, O'Reilly and Google Shopping (no affiliate tags or tracking). Add your car's year, make and model in Settings and the searches include it. These are likely parts, not a diagnosis. |
| **Misfires** | Misfire counts per cylinder, from the car's own misfire test (on newer cars that report it). |
| **Readiness** | The emissions self-tests, and which ones are Ready or Not ready yet. |
| **Live data** | Every value your car supports, updating live, with a search box. |
| **Vehicle** | VIN, calibration ID, engine computer name, protocol, battery voltage, distance since codes were cleared, and an adapter log for troubleshooting. |
| **Extras** | A place for brand-specific data like doors and locks (see the honest note below). |
| **Demo** | A pretend car so you can try every screen with no adapter. Tap **Demo** to turn it on (a blue DEMO MODE bar shows at the top) and **Exit demo** to turn it off, which clears all the fake readings and codes. |

US units (mph, °F, psi) by default. Switch to metric in Settings.

## What you need

- **Windows 10 or 11 laptop** with Bluetooth, using **Google Chrome** or **Microsoft Edge**, and/or
- **Android phone** using **Google Chrome**
- The **Veepeak OBDCheck BLE** (or another ELM327 Bluetooth LE adapter)

> **iPhone and iPad:** Safari and Chrome on iPhone don't support Web Bluetooth, which this app needs to talk to the adapter. Use the free **Bluefy** browser app from the App Store instead: open the same link in Bluefy, tap **Connect**, and allow Bluetooth if it asks (iPhone **Settings > Bluefy > Bluetooth**). Bluefy is made for Web Bluetooth sites, but this app hasn't been tested with it on a real car yet, so Chrome on Android or Windows is the surest choice. Demo mode works in any browser.

## Open the app

The browser only allows Bluetooth on a secure web address (https) or on your own computer (localhost). So the app has to be opened from a web address, not by double-clicking `index.html`.

### Option A: a web link for your phone and laptop (GitHub Pages)

This gives you a link like `https://asav-collab.github.io/obd-dash/` that works on both.

1. On GitHub, open this repository and go to **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick **main** and **/ (root)**, and press **Save**.
3. Wait a minute or two, then open the link GitHub shows at the top of that page.

GitHub Pages on a **private** repository needs a paid GitHub plan. On a free account, the repository has to be **public** first (Settings > General > Danger Zone > Change visibility). The website itself is public either way, but it holds no data about you or your car: everything stays in the browser on your device.

### Option B: run it on your laptop only

1. Install Python from [python.org/downloads](https://www.python.org/downloads/) (tick **"Add python.exe to PATH"** during setup).
2. On this GitHub page, press **Code > Download ZIP**, and unzip it.
3. Double-click **`start.bat`**. It starts a small local web server and opens `http://localhost:8000` in your browser.
4. Leave the black window open while you use the app.

### Install it like an app (optional)

- **Laptop (Chrome/Edge):** click the install icon at the right end of the address bar, or menu **> Install OBD Dash**.
- **Android (Chrome):** menu **⋮ > Add to Home screen** (or **Install app**).

## Connect to your car

1. Plug the Veepeak into the car's OBD2 port. It's under the dashboard on the driver's side, usually near your knees.
2. Turn the ignition **ON** (or start the engine).
3. **Don't pair the adapter in Windows or Android Bluetooth settings.** Bluetooth LE adapters connect straight from the app. If you paired it earlier and it won't show up, remove it from the Bluetooth settings list and try again.
4. Close any other app that might be using the adapter (like Veepeak's own app). It only takes one connection at a time.
5. In OBD Dash, tap **Connect**. A Bluetooth list pops up. Pick the adapter (it usually shows as **VEEPEAK**, or a name with **OBD** in it) and press **Pair**/**Connect**.
6. The first connection can take about 10 seconds while the adapter finds your car's protocol.

**Android:** if Chrome asks for **Nearby devices** (or **Location** on older phones), allow it. Bluetooth must be on.

**Adapter not in the list?** Go to **Settings** in the app and turn on **"Show every Bluetooth device when connecting"**, then try again.

## Trouble codes, the quick version

- **Stored** = confirmed problem, usually with the check engine light on.
- **Pending** = seen once, not confirmed yet.
- **Permanent** = can't be cleared with a scanner. It goes away by itself after the fix, once the car re-tests it while driving.
- **Clear codes** turns the light off, erases the freeze frame, and resets the readiness tests. It doesn't fix anything, and the car won't pass an emissions test until the tests finish again. The app asks before clearing. Do it with the engine off and the ignition on.
- A **flashing** check engine light means a bad misfire right now. Slow down and stop driving when it's safe.

The code meanings live in `js/dtc-codes.js` and work offline. Brand-specific codes (like most `P1xxx`) mean different things per car maker, so the app explains their category and gives a search link.

## About doors, locks and other brand-specific data

Door and lock status is **not part of standard OBD2**. Every brand keeps it in its own module (usually the body control module) with its own request codes, and on many cars that module sits on a separate network a basic adapter can't reach. So no app can read doors on every car with an ELM327.

What can work on some cars: if your car uses 11-bit CAN (most 2008+ cars) and you know your exact car's module address, "mode 22" request and how to decode the answer, you can add it in `js/extras.js`. People find these values in brand-specific tools and communities (for example FORScan for Ford and Mazda, or published custom PID lists for apps like Torque Pro and Car Scanner). The file has a fill-in template. Demo mode shows fake door data so you can see how the page looks.

## Safety

- The app is **read-only**. A safety filter in `js/elm327.js` blocks any request that could write to or reprogram the car. The only change it can make is clearing codes, and only after you confirm.
- Don't look at or tap your phone while driving. Use a mount, or let a passenger watch.

## Editing the app

There's no build step. Edit the files, refresh the browser, done.

| File | What's in it |
|---|---|
| `index.html` | The page layout: top bar, menu and every screen |
| `styles.css` | Colors, sizes and layout (change the `--` variables at the top to restyle) |
| `js/app.js` | Buttons, screens and the live update loop |
| `js/ble.js` | The Bluetooth connection to the adapter |
| `js/elm327.js` | OBD2 requests, decoding and the read-only safety filter |
| `js/pids.js` | The list of live values and their formulas (add new ones here) |
| `js/units.js` | US and metric units |
| `js/dtc-codes.js` | Trouble code meanings and likely causes (add codes here) |
| `js/dtc.js` | Code decoding and severity |
| `js/gauge.js` | How the round gauges are drawn |
| `js/simulator.js` | The demo car |
| `js/health.js` | The status tiles: green/yellow/red limits and the tap explanations (change the numbers here) |
| `js/parts.js` | Which parts go with which codes and tiles, and the store search links |
| `js/extras.js` | Brand-specific data (doors etc.) and the template |
| `sw.js` | Offline support |

**After you change files**, open `sw.js` and bump `VERSION` (for example `obd-dash-v1` to `obd-dash-v2`). That tells phones and laptops to download the new copy. The app then shows an **Update now** bar.

### Tests

With [Node.js](https://nodejs.org) installed, run `npm test` in this folder. The tests check the decoding with made-up adapter replies, including a full pretend session.

## Troubleshooting

| Problem | Try this |
|---|---|
| No Bluetooth list appears | Use Chrome or Edge (Windows), Chrome (Android), or Bluefy (iPhone), opened from the https link or localhost. |
| "Could not connect" with no car | That's expected: the adapter only turns on when it's plugged into a car. |
| Adapter not listed | Ignition on, adapter light on, not paired in OS settings, no other app connected, then try "Show every Bluetooth device" in Settings. |
| "The car did not answer" | Turn the ignition fully ON, wait a few seconds, and connect again. |
| A gauge says "Not on this car" | Your car doesn't report that value over OBD2. That's normal. |
| Misfires page says not supported | Your car doesn't report misfire counts. Misfire codes (P0300 to P0312) still show on the Codes page. |
| Something else | Open **Vehicle > Adapter log** to see exactly what was sent and received. |

## License

MIT. See `LICENSE`.
