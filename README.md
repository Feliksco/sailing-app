# Passage

A sailing navigation app for Android: a chart with your boat on it, a route you
can bend with tack points, and a live ETA that uses your current speed, your
speed history and the wind forecast.

It is an aid, not a certified chart plotter. The maps are not official nautical
charts and can be missing depths, rocks and marks. Keep proper charts and a
lookout.

## Install on your phone

1. On GitHub, open **Releases** and download `passage.apk` from the latest
   release. (Each pull request also has the APK under **Actions → the run →
   Artifacts**.)
2. Open the file on your phone and allow installing from that source.
3. Start the app, tap **Start tracking**, and allow location (choose
   **Precise**) and notifications.

Later builds install over the top and keep your route and log.

Some phones (Samsung, Xiaomi, Oppo and others) stop background apps to save
battery. If tracking stops with the screen off, set the app's battery use to
**Unrestricted** in the phone's settings.

## Using it

- **Start tracking** turns on GPS. A notification stays up while it runs, and
  it keeps running with the screen off or the app in the background.
- **Edit route**, then tap the chart where you are going. After that, each tap
  adds a **tack point**; drag a point to move it, tap it to remove it or to
  head for it next. Long-press the chart to add a point without editing.
- The chart fills the screen. A panel along the top shows arrival time, speed,
  course and wind, with a line under it saying whether you are being tracked
  and where you are heading. Pull up the drawer at the bottom (or tap
  **Plan**) for the full plan, and push it down again to get the chart back.
- **Plan** lists every leg: course, distance, expected wind, which tack you
  will be on, speed and arrival time. A leg too close to the wind to sail
  straight is drawn dotted and offers to add 1, 3 or 5 tack points for you.
- Tap the **Wind** gauge to see the forecast, or to enter the wind you can
  actually see. Your figure is used for three hours, then the forecast returns.
- Legs are coloured by tack: red for port, green for starboard. The pink wedge
  on the boat is the sector too close to the wind to sail.
- The phone buzzes and shows an alert when you reach a tack point or arrive.
- **Settings → Run demo** sails a simulated boat down your route at 20× speed.

### Colours

**Settings → Screen → Colours** has three looks:

- **Dark** (the default): dark panels around the chart.
- **Light**: dark text on pale panels, which is easier to read in direct sun.
- **Night**: red on black, with the chart dimmed, to keep your eyes adjusted
  to the dark.

Teal means something is on: tracking, a chosen option, a switch. On the chart
itself the colours are a paper chart's and do not change with the look, except
at night: magenta for your route, red for port tack, green for starboard.

### Club weather

The **Weather** button on the chart opens Mornington Yacht Club's weather
station and harbour camera, used with the club's permission.

- Wind now, 10 and 20 minute averages, direction, today's strongest gust,
  pressure with its 1 and 3 hour change, and air temperature.
- The last hour of wind speed as a graph, and of wind direction as a compass:
  the arrow is the last five minutes, the darker wedge the last ten and the
  faint wedge the whole hour. The row of arrows under it is the same hour in
  five-minute steps, oldest on the left. Arrows point the way the wind is
  blowing.
- Readings refresh every minute while the page is open and say when the
  station last reported. They are from the club at Mornington, not from where
  the boat is, and they do not feed the ETA.
- The camera is the club's YouTube live stream. It only starts when you tap
  it, because live video uses mobile data.
- Station readings load in the Android app only. The club's server answers web
  pages on its own site and nothing else, so the browser version cannot read
  them.

### Boat instruments over Bluetooth

The Android app can show depth, speed through the water, heel and water
temperature from an Airmar Bluetooth smart sensor (DST810 and similar), which
sends plain NMEA 0183 text over Bluetooth.

1. Close the Airmar CAST app. The sensor talks to one app at a time.
2. **Settings → Boat instruments → Find my sensor**, allow the Bluetooth
   permission, and pick the sensor (its name starts with `DST`).
3. A second row of readings appears in the top panel. The app reconnects by
   itself when the sensor comes back in range.

The app only listens; it never writes to the sensor, so calibration and
settings stay with CAST. Depth is shown as the sensor reports it: below the
transducer, unless an offset was set in CAST. Water speed is shown without a
sign: the DST810 sends a negative figure over Bluetooth for a speed the boat's
own display shows as positive. These readings are for display
and are not yet used in the ETA. Wind instruments on NMEA 2000 are not on this
link; that would take an NMEA 2000 to Wi-Fi gateway.

## How the ETA is worked out

1. **Wind.** An hourly forecast (Open-Meteo, 10 m wind) is fetched for the
   boat, each mark and points along long legs, and refreshed every half hour.
2. **Boat.** A speed table for a typical cruising keelboat, scaled to your
   boat's length, gives the speed for each wind strength and angle.
3. **Your sailing.** While you sail, the app compares your GPS speed with what
   the table expects and keeps two figures: how you are doing right now, and
   your long-run average. The ETA starts from the first and drifts to the
   second over a couple of hours.
4. **The route.** The plan steps along each leg in half-mile pieces, looking up
   the wind forecast for the time the boat will be there.

A leg inside the no-go zone is timed as if you tack up it. With no wind data,
the ETA falls back to your average speed over the last half hour. The header
also shows a plain "distance ÷ current speed" time as a cross-check.

What it does not know: tide and current (only as far as they show up in your
GPS speed), sea state, land, depth and traffic. Tack suggestions are geometry
only. Check every leg on a proper chart.

## Charts

| Background | Source | Notes |
| --- | --- | --- |
| Map | OpenStreetMap | Coastline, harbours, place names |
| Depth | Esri World Ocean Base | Depth shading only, coarse when zoomed in |
| Satellite | Esri World Imagery | Useful for spotting reefs and shoals |
| Sea marks overlay | OpenSeaMap | Buoys, lights, harbours; coverage varies |

All of these need a data connection. Tiles you have already viewed are usually
cached by the phone, but there is no offline download yet.

## Development

Needs Node 24.

```sh
npm install
npm run dev        # browser version at http://localhost:5173
npm test           # navigation maths, ETA, tack suggestions
npm run test:live  # checks the real map and forecast services answer
npm run build
```

The browser version only tracks while the page is open with the screen on;
background tracking needs the Android app.

To build the APK yourself you need JDK 21 and the Android SDK:

```sh
npm run android:sync
cd android && ./gradlew assembleDebug
```

GitHub Actions does this on every push (`.github/workflows/build.yml`) and
publishes the APK from `main` as the `latest` release.

The APK is signed with the key in `android/app/debug.keystore`, which is in the
repository on purpose so every build can update the last one. Anyone with the
repository can sign an update with it, so keep the repository private or
replace the key before sharing the app more widely.

### Layout

- `src/core/` navigation maths, boat speed table, wind, ETA, tack suggestions (no UI, fully tested)
- `src/app/` app state, actions, demo mode
- `src/platform/` GPS, background service, alerts, keep-awake, Bluetooth sensor, club weather station
- `src/ui/` chart and screens; `src/styles.css` holds the colours, type and spacing for all three looks
- `android/` the Android wrapper (Capacitor)
