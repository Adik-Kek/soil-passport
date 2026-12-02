# soil-passport

Soil health analyzer for a phone, for the BIOBUZZ season. Take or upload a photo of the ground and the app says one of:

- **Soil is healthy**
- **Soil is on the verge of degrading**
- **Soil is degraded**

It has the same tabs, design and functions as last year's ARTI-PASSPORT (STAT, SCANNER, DATA, SETTINGS), in soil colours. No Jetson is needed.

## Install on an iPhone (Xcode)

1. Open `ios/SoilPassport.xcodeproj` in Xcode.
2. If Xcode says iOS is not installed, open Xcode → Settings → Components and install it. This is a download of several GB.
3. Add an Apple ID in Xcode → Settings → Accounts. A free one works.
4. Select the **SoilPassport** target → Signing & Capabilities, then choose your team. If the bundle ID is rejected as taken, change it to something unique, such as `com.yourname.soilpassport`.
5. Connect the iPhone and allow it to trust this Mac. Turn on Developer Mode in iPhone Settings → Privacy & Security.
6. Choose the iPhone at the top of Xcode and press Run. The first time, trust the developer in iPhone Settings → General → VPN & Device Management.

With a free Apple ID, the app stops opening after 7 days. Connect the phone and press Run again to renew it. A paid Apple Developer account lasts a year and allows App Store or TestFlight release.

If Xcode says the iPhone's iOS version is not supported, update Xcode from the App Store.

The iOS app bundles the `public/` folder directly, so edits there are included in the next build. It runs entirely on the phone: online mode needs a published server, so inside the iOS app it currently falls back to on-phone analysis.

## What it recognises

The app first works out what the photo shows, then reports one of:

- Soil: the three soil results above
- Flower: **Flower is healthy** or **Flower is damaged**
- Anything else: it says it is not soil or a flower
- Unsure (under 50% confident): it asks for a closer, clearer photo

MobileNet, a pretrained image network, describes the photo, and a small model trained on the labelled photos in `tests/photos` makes that first decision. Both run on the phone, with no internet (about 7 MB added). To improve it, add photos to those folders and run `npm run train` (macOS). It re-measures accuracy and writes `tests/photos/RESULTS.txt`. Latest results are in that file.

## Admin menu: soil temperature and moisture

Press **O and P together** on a keyboard, or tap the **dot next to ONLINE/OFFLINE** at the top right, to open the hidden admin menu. Enter the soil temperature (°C) and moisture (%) measured with a soil thermometer and moisture meter, then press SAVE. They're used in every analysis until changed:

- Readings outside a good range lower the soil score, which can change the soil verdict.
- Every record shows both readings and what they mean.
- In online mode they're sent to the AI along with the photo.

The ranges and penalties are in `public/js/readings.js`.

## Photos showing a flower and soil

When the model sees both, the app checks both and reports both, for example "Flower is healthy. Soil is degraded." When it's unsure, it still gives its best guess, marked UNSURE. Check any photo on the computer with `npm run check-photo -- path/to/photo.jpg`.

## How the two modes work

| Mode | Where the analysis runs | Needs internet |
|---|---|---|
| Offline | On the phone, from the photo's colour and texture (`public/js/analysis.js`) | Only for the very first visit |
| Online | Claude AI, through `api/analyze-online.js` | Yes. If the server cannot be reached, the phone takes over |

The "JETSON LINK" line in the terminal is only an animation, and it says so on screen. Nothing is sent to a Jetson.

Neither mode replaces a lab test. The offline thresholds are starting guesses: photograph soil samples whose condition you know, then adjust `SETTINGS` in `public/js/analysis.js` until the verdicts match.

## Live site

https://soil-passport-nine.vercel.app

On a phone, open it once with internet, wait a few seconds, then use Share → Add to Home Screen (iPhone) or menu → Add to Home screen (Android). It then opens as an app and works offline.

To publish changes, run `npx vercel@latest deploy --prod` in this folder.

## Put it online (Vercel)

1. Upload this folder to a new Vercel project. It has no build step.
2. For online mode, add an environment variable `ANTHROPIC_API_KEY` in the Vercel project settings. Without it, the app still works, and online mode uses the phone.
3. Set a monthly spending limit in the Claude Console. Anyone who finds the URL can trigger online analyses, and the endpoint has no login or rate limit.

## Put it on the phone

1. Open the Vercel URL on the phone once, with internet, and allow the camera.
2. Add it to the home screen: Share → Add to Home Screen on iPhone, or the menu → Add to Home screen on Android.
3. It now opens with no internet.

The camera only works over `https://` or on `localhost`, which Vercel provides.

## Develop

```bash
npm install
```

```bash
npm test
```

```bash
npm start
```

`npm start` serves the app at http://localhost:8123 without the online endpoint.

## Layout

```
public/            what the phone loads
  js/analysis.js   on-phone soil grading (pure functions, tune SETTINGS here)
  js/analyzer.js   picks online or on-phone, handles fallback
  js/record.js     turns results into the soil record fields
  js/store.js      saved history, settings and counters
  js/photo.js      camera crop, file reading, resizing
  js/terminal.js   the analysis terminal
  js/sounds.js     beeps
  js/app.js        connects everything to the page
  sw.js            offline support for the web version
ios/               the Xcode project that wraps public/ as an iOS app
api/               the online mode server function
tests/             automated tests
tools/             regenerates the app icons
```
