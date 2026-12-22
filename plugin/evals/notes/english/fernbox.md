# Fernbox

- Fernbox is a small controller that waters and ventilates hobby greenhouses without a cloud account. ^fernbox-what
- Team
  - Marta Velde: enclosure, circuit board and certification ^marta-velde-role
  - Oskar Lindqvist: firmware and radio ^oskar-role
  - Priya Raman: growers, support and sales ^priya-role
- Goals for 2026
  - 200 paid units with growers by the end of October ^goal-units
  - Return rate under 4 %
  - No subscription for the basic features ^no-subscription
- Capacity
  - The team can handle about 35 support conversations a week before firmware work slows down. ^team-capacity
  - The battery pack holds 5,200 mAh, enough for nine nights without sun in the winter profile. ^battery-capacity

# Fernbox hardware

- Board revisions
  - Rev C moved the buck converter away from the antenna, which gave the radio 6 dB more headroom. ^rev-c
  - Rev D adds the tamper pad and drops the second relay. ^rev-d
- Sensors
  - Soil moisture: capacitive probe, part CSM-118, runs on 3.3 V ^soil-probe
  - Air temperature and humidity: part HTX-40, needs its filter cap or it reads 4 % high after rain ^air-sensor
  - Leaf wetness: removed in Rev D, because no grower ever opened that chart ^leaf-sensor-removed
- Serial numbers of our own units
  - Bench unit: FBX-D-00417 ^serial-bench
  - Roof unit: FBX-D-00471 ^serial-roof
  - Unit on loan to the botanical garden: FBX-C-00093 ^serial-garden
- Why did water get inside the box? ^leak-question
  - Through the cable gland, not the lid. It was tightened before the cable was in place, so the seal sat crooked. ^leak-cause
  - Fix: tighten the gland last, then hang the box upside down under the shower for ten minutes. ^leak-fix
- The relay clicks but the pump stays off: the 2 A fuse next to the pump terminal is blown. Spares are in the blue drawer. ^pump-fuse
- Overheating
  - In direct sun the inside of the grey enclosure reached 71 °C and the display went black. ^overheat-display
  - The white enclosure stayed at 54 °C in the same place. We ship white only. ^white-enclosure

# Fernbox firmware

- Error codes
  - E17: the soil probe answers but the value never changes, usually a probe that is not pushed in ^error-e17
  - E71: the vent motor drew too much current and was stopped ^error-e71
  - E07: the clock lost its time after a flat battery ^error-e07
- Settings growers ask about
  - `vent.hysteresis_c` is the gap between opening and closing the vent. Default 1.5. ^setting-hysteresis
  - `water.max_minutes` stops any single watering. Default 12. ^setting-max-minutes
- Units restarted by themselves around sunrise ^dawn-restarts
  - Dew settled on the humidity sensor and held the data line low. The watchdog then reset the board. ^dawn-cause
  - Since 1.8.2 the driver gives up after 40 ms and marks the reading as missing. ^dawn-fix
- Updating over the air
  - Never below 30 % battery: two units stopped halfway in April and had to be opened. ^ota-battery
  - A failed update falls back to the previous version after three bad starts. ^ota-rollback
- Release 1.9
  - New: frost mode closes the vent and keeps the fan off below 3 °C ^frost-mode
  - Fixed: watering could run twice when the clock went back an hour in autumn ^dst-double-watering

# Fernbox decisions

- Radio
  - 2026-03-11: we go with LoRa. Range matters more than speed, and one gateway covers a whole allotment. #decision ^radio-lora
  - 2026-06-24: we replace LoRa with Thread. Growers did not want to buy a gateway, and most already own a home hub. #decision ^radio-thread
- Price
  - 2026-04-02: 149 euros including the soil probe. #decision ^price-149
  - 2026-08-19: 179 euros from September. The probe got more expensive and nobody in the pilot named price as a problem. #decision ^price-179
- Display
  - 2026-05-06: we keep the small e-paper screen, though it adds 7 euros. People trust a box that shows what it is doing. #decision ^keep-display
- Where units are assembled
  - 2026-02-18: assembly moves from Ostrava to Porto after the summer. #decision ^assembly-porto
  - 2026-07-30: assembly stays in Ostrava. The Porto workshop could not promise more than 60 units a month. #decision ^assembly-ostrava
- App
  - We will not build a phone app this year. The settings page served by the box itself is good enough. #decision ^no-app

# Fernbox pilot growers

- Allotment Nordhang, 14 units
  - They water twice a day and hate getting messages at night. ^nordhang-messages
  - Asked for a paper card with the three buttons explained. ^nordhang-card
- Botanical garden Elmsee, 1 unit on loan until 30 November ^elmsee-loan
  - The orchids need 80 % humidity, which our fan logic fights. Switched to manual for now. ^elmsee-orchids
- Tomato grower Henk Verbruggen, 6 units
  - Lost a row of seedlings in May because the vent stayed shut on a hot Sunday. ^henk-seedlings
  - Wants to pay by invoice, 30 days. ^henk-invoice
- What growers praise most: the box keeps working when the internet is down. ^praise-offline
- What they complain about most: the wall bracket. Four screws, and one is behind the pipe. ^complaint-bracket

# Fernbox suppliers

- Enclosures: Plastika Bielak in Łódź. Contact Tomasz Bielak, answers by phone, rarely by mail. ^supplier-enclosure
  - Minimum order 250 pieces, 5 weeks. ^enclosure-lead-time
- Circuit boards: Hallstrom Boards. Minimum 100 pieces, 12 working days, 9 with the express fee. ^pcb-lead-time
- Soil probes: Senzor Kft. They raised the price from 6.10 to 8.40 euros in July. ^probe-price
  - Second source: Agrilek, 7.90 euros, but the cable is only 60 cm. ^probe-second-source
- Batteries: never by air freight. The August box was held at customs for 16 days. ^battery-customs

# Fernbox July retrospective

- What went wrong in spring
  - In the second week of May nine units stopped watering because the free database of our time server ran full. We noticed after two days, from a grower's phone call. ^may-outage
  - The April update bricked two units. ^april-bricked
- What went well
  - Support answers were under four hours on average. ^support-speed
- What we change
  - An alarm when a unit has been silent for six hours ^silent-alarm
  - Every update goes to our own three units first, for a week ^staged-updates

# Fernbox weekly notes

- 2026-09-08, everyone present. Priya started with the sales numbers: 121 units are out, 17 of them in the last two weeks, most through the allotment newsletter and hardly any through the web shop. The shop loses people on the shipping page, where the price for Switzerland is wrong, and she will ask the shop provider to fix it. Then we talked about the wall bracket again. Marta showed a printed version with two screws and a hook, which can be mounted with one hand. It holds 11 kilos in her kitchen, but the hook is too thin for injection moulding, so she makes it 1 mm thicker and prints five more. Oskar has the Thread radio running on the bench, with a range of 38 metres through two walls. He is worried about growers with an old hub that only knows the first Thread version, and he wants to write a page that lists which hubs work. We agreed that the list goes on the website before the first Thread units ship. After that came support. The most common question is still how to pair the box a second time after moving it, and the answer is hidden on page nine of the manual. Priya writes a card for the box. Last point: the trade fair in Ghent. The stand costs 1,900 euros for three days without electricity, and electricity is another 240. We decided not to take our own stand. Henk offered us a table in his, for free, if one of us helps him sell tomatoes on Saturday morning. Oskar goes. ^weekly-september
- 2026-09-22, without Marta. The thicker hook works. The mould for the bracket costs 3,400 euros and takes seven weeks, so the first 80 units still ship with the four-screw bracket and get the new one by post later. Oskar found out why some boxes forget their schedule: the settings were written to flash while the pump started, and the voltage dip cut the write short. He now waits until the pump has been off for a second. The remaining boards of Rev C go to schools for a small fee, because they lack the tamper pad and we do not want to explain that to customers. Priya spoke to the insurance company. Product liability is 1,120 euros a year up to a cover of two million, and they want to see the report about the battery before they sign. Marta has that report, so this waits until she is back on Monday. The website text about frost mode is wrong: it says the fan runs slowly below 3 degrees, but it is off. Oskar corrects it. ^weekly-late-september
- To do from the weekly
  - TODO Send Tomasz Bielak the new bracket drawing ^task-bracket-drawing
  - TODO Correct the shipping price for Switzerland in the web shop ^task-swiss-shipping
  - DOING List of hubs that work with Thread ^task-hub-list
  - DONE Order 100 boards of Rev D ^task-order-boards
