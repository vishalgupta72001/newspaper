# Newspaper

A morning newspaper for the Eleph-label / ToPrint "P1" Bluetooth label printer,
printed straight from your phone.

Open the site in **Chrome on Android**, tap **Print today's paper**, and pick the
printer (`P1_xxxx`). Use *Add to Home screen* to install it as an app.

- Weather: [Open-Meteo](https://open-meteo.com) · News, "On this day", "Did you know":
  Wikipedia's daily featured feed · Tech: Hacker News front page
- Everything runs in the browser. Your to-do list and settings stay on the phone.
- Printing uses Web Bluetooth: TSPL label commands on BLE characteristic `0x2AF1`,
  following the protocol notes in [TiMini Print](https://github.com/dejniel/timini-print) (Apache-2.0).
- Keep the Eleph-label phone app disconnected while printing.
