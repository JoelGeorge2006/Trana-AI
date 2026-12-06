# Run Trana AI: device setup and demo script

This guide prepares the server, the foreman phone and the LoRa base station, then runs the demo from start to finish.

---

## 1. Server

### Local (one laptop)

```bash
npm install
cp .env.example .env.local     # set GEMINI_API_KEY
npm run dev                    # http://localhost:3000
```

### Deployed

Follow [README → Deployment](README.md#13-deployment). Use the deployed URL wherever this guide says `http://localhost:3000`.

### Check the server

| Check | Expected |
|---|---|
| Open `/login`, sign in as `admin@trana.site` / `trana-admin` | The Overview page opens |
| Open `/chat`, ask "Which machines should I off-hire today?" | An answer with **Recommend / Do not / Needs a check** and clause citations |
| `POST /api/mcp` with `tools/list` | Six tools |

---

## 2. Foreman phone (Android)

### Requirements

- Android 8 or later, USB debugging on (**Settings → About phone → tap Build number 7 times → Developer options → USB debugging**).
- On the Mac: JDK 21 and the Android command-line tools.

### Build and install

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run mobile:build
npm run mobile:install          # also runs: adb reverse tcp:3000 tcp:3000
```

- With USB connected, the phone reaches the laptop at `http://localhost:3000` through `adb reverse`.
- For a deployed server, build with `VITE_TRANA_SERVER=https://<app> npm run mobile:build`, or tap **Server** on the sign-in screen and enter the URL.

### First start on the phone

1. Sign in as `foreman.b@trana.site` / `trana-foreman`.
2. Allow **Microphone** and **Camera**.
3. Pick the language chip (default **हिंदी**).
4. Check that the green microphone dot shows in the status bar and the screen says **Listening for "Hey Trana"**.

### Offline speech (optional)

Android can recognise speech with no internet if the language pack is installed: **Settings → System → Languages → Speech → Offline speech recognition → Hindi (India)**. The exact menu names vary by phone maker.

### Debugging

```bash
adb logcat | grep "\[trana\]"       # the words Android heard, and speech errors
```

---

## 3. LoRa base station (optional)

1. On the server, set `GATEWAY_TOKENS=GW-01:<secret>` (local default: `GW-01:dev-gateway-token`).
2. Plug the LoRa receiver into the PM laptop by USB. Find the port: `ls /dev/cu.usb*`.
3. Start the bridge:

   ```bash
   TRANA_SERVER=http://localhost:3000 GATEWAY_TOKEN=dev-gateway-token \
     node scripts/lora-bridge.mjs /dev/cu.usbserial-0001
   ```

4. In the phone app, tap **Connect** in the LoRa row and pick the LoRa sender.
5. Test with no radio: `echo "TR1|t1|u-fm-b|hi-IN|SL-07|S|SL-07 band hai" | TRANA_SERVER=http://localhost:3000 GATEWAY_TOKEN=dev-gateway-token node scripts/lora-bridge.mjs -`

Wiring, the line format and reference firmware: [`docs/LORA.md`](docs/LORA.md).

---

## 4. QR stickers

1. Open **Admin → QR stickers for the machines**.
2. Print the page and stick each code on its machine.
3. Print them after you deploy, so the codes hold the live address.

---

## 5. Demo script (about 4 minutes)

Open the website on the laptop (Overview) and hold the phone so the audience can hear it.

| # | Who | Says or does | What the audience sees |
|---|---|---|---|
| 1 | Foreman | "Hey Trana." | The orb reacts |
| 2 | Trana | "हाँ जी, बोलिए। आज साइट पर क्या अपडेट है?" *(Yes, go ahead. What's today's update on site?)* | Screen: **Listening. Tell me today's update.** |
| 3 | Foreman | "Generator DG-02 aaj bhi band raha. Zone B ka kaam khatam ho gaya. Scissor lift SL-07 bhi teen din se idle hai." | Live transcript on the phone |
| 4 | Trana | "समझ गया। DG-02 बंद, SL-07 तीन दिन से idle, ज़ोन B का काम पूरा। कोई फ़ोटो भेजनी है?" | The website shows new recommendations for DG-02, SL-07 and the Zone B machines, each with a quoted clause |
| 5 | Foreman | "Haan." Scans the QR on the machine, then photographs the hour meter | ML Kit scanner, then the camera |
| 6 | Trana | "फ़ोटो और QR मिल गए। डेटा प्रोजेक्ट मैनेजर को भेज दिया।" | **Analytics**: the photo under the scanned machine |
| 7 | PM | Opens **Chat**: "What should I do about SL-07?" | Gemini calls the MCP tools and answers with the notice clause |
| 8 | PM | Clicks **Proceed** on the SL-07 recommendation | **Mail**: the off-hire notice draft, ready to approve |
| 9 | Foreman | Taps **Scan form** and photographs a paper log sheet | Gemini reads the fields into data points |
| 10 | (Optional) | Turn mobile data off on the phone and report again | The report goes by LoRa; **Admin → LoRa base station** lists it, and Analytics shows "Via LoRa" |

### If something goes wrong

| Problem | Fix |
|---|---|
| The phone does not react to "Hey Trana" | Speak closer to the phone. Check `adb logcat \| grep "\[trana\]"` for what it heard. Tap the orb to restart listening |
| "Cannot reach the server" on sign-in | Run `adb reverse tcp:3000 tcp:3000` again, or check the server address |
| Replies are in English, not Hindi | Pick **हिंदी** on the language chips |
| No QR scanner on first use | Google Play services downloads the scanner module the first time. Wait a few seconds and try again |
| Chat says "rules-only" | `GEMINI_API_KEY` is not set on the server |
| Data disappears after a restart | Supabase is not configured; the server is using the in-memory store |
