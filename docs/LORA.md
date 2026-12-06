# LoRa link: foreman phone → PM base station

Use this link when the site has no mobile network. The foreman's phone keeps working. Short text reports go by radio to the project manager's office.

```
Foreman phone ──Bluetooth LE──▶ LoRa sender ~~ LoRa radio ~~▶ LoRa receiver ──USB──▶ PM laptop
                                                                                      │
                                              scripts/lora-bridge.mjs ──HTTPS──▶ /api/lora (Trana server)
```

## What goes over LoRa

- Only text. Photos and scanned forms are too large. The phone keeps them and uploads them when the internet is back.
- One report is one line of UTF-8 text, at most 200 bytes:

  ```
  TR1|<client_id>|<foreman_id>|<lang>|<machine_id or ->|<kind>|<text>
  TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|SL-07 kal se band hai
  ```

  | Kind | Meaning |
  |---|---|
  | `N` | Note |
  | `S` | Stopped working |
  | `M` | Wrong specification |
  | `D` | Damage |
  | `O` | Ready to off-hire |
  | `H` | Hour-meter reading |

- The phone sets the kind and the machine ID from the words it heard. Gemini on the server reads the full text again.
- `client_id` stops duplicates. A report can arrive by LoRa and later by internet. The server saves it once.

## 1. Phone → LoRa sender (Bluetooth LE)

The Trana app connects to the sender over Bluetooth LE. Tap **Connect** in the LoRa row of the app, then pick the sender.

The sender must expose a BLE serial service. The app supports two layouts:

| Layout | Service | Phone writes to | Phone listens on |
|---|---|---|---|
| Nordic UART (ESP32 boards) | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` | `6e400002-…` (RX) | `6e400003-…` (TX, notify) |
| HM-10 / CC2541 module | `0000ffe0-…` | `0000ffe1-…` | `0000ffe1-…` (notify) |

- The phone sends the line in 20-byte chunks and ends it with `\n`. The sender must join the bytes until `\n`, then transmit the full line by LoRa.
- If the sender gets `ACK|<client_id>` back by LoRa, it must notify that line to the phone. The phone then shows "Sent" for that report. This step is optional.
- If your sender is an Arduino with no Bluetooth, add an HM-10 module on its serial pins. Classic Bluetooth modules (HC-05, HC-06) do not work with the app.

## 2. LoRa receiver → PM laptop (USB serial)

- Plug the receiver into the laptop by USB.
- The receiver must print each packet as one line on the serial port, at 115200 baud. Text before `TR1|` is ignored. `RSSI:-71` and `SNR:7.5` on the same line are read and stored.
- If the receiver reads `ACK|<client_id>` from the serial port, it can transmit it back by LoRa. This step is optional.

Find the port:

```bash
ls /dev/cu.usb*        # macOS, for example /dev/cu.usbserial-0001
ls /dev/ttyUSB* /dev/ttyACM*   # Linux
```

## 3. Bridge → Trana server

1. On the server, set `GATEWAY_TOKENS=GW-01:<long-random-secret>` (Vercel → Settings → Environment Variables).
2. On the PM laptop, in this repository:

   ```bash
   TRANA_SERVER=https://<your-trana-url> GATEWAY_TOKEN=<long-random-secret> \
     node scripts/lora-bridge.mjs /dev/cu.usbserial-0001 115200
   ```

3. Test with no radio:

   ```bash
   echo "TR1|test1|u-fm-b|hi-IN|SL-07|S|SL-07 band hai" | \
     TRANA_SERVER=http://localhost:3000 GATEWAY_TOKEN=dev-gateway-token node scripts/lora-bridge.mjs -
   ```

- The bridge needs no npm packages.
- If the office internet is down, the bridge keeps lines in `scripts/lora-queue.jsonl` and retries every 15 seconds.
- Each report appears on the website at once: **Analytics** voice logs (badge "Via LoRa"), **Chat** recommendations, and **Admin → LoRa base station**.

## Reference firmware (ESP32 + SX1276/SX1278, Arduino)

Use this only if your own sketches need changes. Libraries: `LoRa` by Sandeep Mistry, and the ESP32 BLE library that ships with the ESP32 Arduino core. Use the same frequency, spreading factor and sync word on both boards. 865–867 MHz is licence-free in India.

### Sender (BLE ↔ LoRa)

```cpp
#include <SPI.h>
#include <LoRa.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLE2902.h>

#define LORA_SS 5
#define LORA_RST 14
#define LORA_DIO0 2
#define NUS_SERVICE "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define NUS_RX      "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
#define NUS_TX      "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

BLECharacteristic *txChar;
String rxBuf, outLine;
volatile bool haveLine = false;

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    rxBuf += String(c->getValue().c_str());
    int nl = rxBuf.indexOf('\n');
    if (nl >= 0) { outLine = rxBuf.substring(0, nl); rxBuf = rxBuf.substring(nl + 1); haveLine = true; }
  }
};

void setup() {
  Serial.begin(115200);
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(866E6)) { Serial.println("LoRa init failed"); while (true) delay(1000); }
  LoRa.setSpreadingFactor(9);
  LoRa.setSyncWord(0x54);
  LoRa.enableCrc();

  BLEDevice::init("Trana-LoRa");
  BLEServer *server = BLEDevice::createServer();
  BLEService *svc = server->createService(NUS_SERVICE);
  txChar = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(NUS_RX, BLECharacteristic::PROPERTY_WRITE);
  rx->setCallbacks(new RxCallbacks());
  svc->start();
  BLEDevice::getAdvertising()->addServiceUUID(NUS_SERVICE);
  BLEDevice::startAdvertising();
}

void loop() {
  if (haveLine) {
    haveLine = false;
    LoRa.beginPacket(); LoRa.print(outLine); LoRa.endPacket();
    Serial.println("Sent: " + outLine);
  }
  int size = LoRa.parsePacket();
  if (size) {
    String msg; while (LoRa.available()) msg += (char)LoRa.read();
    if (msg.startsWith("ACK|")) { msg += "\n"; txChar->setValue(msg.c_str()); txChar->notify(); }
  }
  if (!BLEDevice::getServer()->getConnectedCount()) BLEDevice::startAdvertising();
  delay(5);
}
```

### Receiver (LoRa ↔ USB serial)

```cpp
#include <SPI.h>
#include <LoRa.h>

#define LORA_SS 5
#define LORA_RST 14
#define LORA_DIO0 2

void setup() {
  Serial.begin(115200);
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(866E6)) { Serial.println("LoRa init failed"); while (true) delay(1000); }
  LoRa.setSpreadingFactor(9);
  LoRa.setSyncWord(0x54);
  LoRa.enableCrc();
}

void loop() {
  int size = LoRa.parsePacket();
  if (size) {
    String msg; while (LoRa.available()) msg += (char)LoRa.read();
    Serial.print(msg); Serial.print(" RSSI:"); Serial.print(LoRa.packetRssi());
    Serial.print(" SNR:"); Serial.println(LoRa.packetSnr());
  }
  if (Serial.available()) {               // "ACK|<client_id>" from the bridge
    String ack = Serial.readStringUntil('\n'); ack.trim();
    if (ack.startsWith("ACK|")) { LoRa.beginPacket(); LoRa.print(ack); LoRa.endPacket(); }
  }
}
```

Change the pin numbers to match your board (for example, TTGO LoRa32 uses SS 18, RST 14 or 23, DIO0 26).
