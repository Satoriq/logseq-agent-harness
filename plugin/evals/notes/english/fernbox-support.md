# Fernbox support log

- January to March
  - 01-14 Nordhang: display shows the time one hour off. Region was set to Lisbon. ^sup-timezone
  - 01-29 Bettina Kroll: box says "no probe". The plug was in the wrong socket, B instead of A. ^sup-wrong-socket
  - 02-03 Elmsee: wants readings every minute, not every ten. Told them it empties the battery in four days. ^sup-interval
  - 02-17 Henk: box fell off the wall, corner broken, still works. Sent a new lid for free. ^sup-fell
  - 02-26 Bettina Kroll again: vent opens at night. She had swapped the day and night values. ^sup-day-night
  - 03-05 Community garden Westhof: pump runs for two seconds and stops. Hose had a kink behind the barrel. ^sup-kink
  - 03-19 Rasmus Thorne: beeping every 30 seconds, thought it was the smoke alarm. Low battery signal. ^sup-beeping
- April to June
  - 04-02 two units dead after the update, both under 20 % battery. Replaced both the same day. ^sup-dead-update
  - 04-11 Westhof: ants inside the box. Sealed the unused cable hole with a rubber plug. ^sup-ants
  - 04-23 Rasmus Thorne: asks for a longer probe cable. 3 metres is the limit, after that the values jump. ^sup-cable-length
  - 05-06 Lotte Hammer: tomatoes got water at noon and burned. Default schedule is 6:00, she had changed it by accident with the side button. ^sup-side-button
  - 05-15 five calls in one day, all "not watering". Time server. See retrospective. ^sup-five-calls
  - 05-28 Nordhang: one unit reports 100 % soil moisture all day. Probe stood in a puddle. ^sup-puddle
  - 06-09 Lotte Hammer: forgot the PIN. Hold both buttons for ten seconds, then the PIN is 0000 again. ^sup-pin
  - 06-21 Elmsee: mist nozzles blocked by lime. Not our part, sent them the vinegar trick. ^sup-lime
- July to September
  - 07-04 Henk: can he connect two vents to one box? Yes, with the Y cable, but both open together. ^sup-two-vents
  - 07-18 Westhof: display unreadable in the evening. There is no backlight, that is how e-paper works. ^sup-backlight
  - 08-05 Karim Osei: box is offline every afternoon. Neighbour's microwave? No: the metal door is open then and stands in front of the antenna. ^sup-metal-door
  - 08-14 Karim Osei: thanks, moved the box 40 cm to the left, all good. ^sup-moved-box
  - 08-30 Bettina Kroll: wants her money back because the cat knocked it over. Offered a repair for 35 euros instead. ^sup-cat
  - 09-09 school in Lindau: 12 boxes, one teacher, no idea who set the PINs. Reset all by phone. ^sup-school
  - 09-26 Lotte Hammer: E07 after the winter storage. Set the clock, charge it for six hours. ^sup-e07-storage
- Answers we give often
  - Pairing again after a move: hold the left button until the drop symbol blinks, then open the settings page within two minutes. ^pair-again
  - "It waters although it rained": the probe is under the roof, it can't know. Move it or set the rain pause by hand. ^rain-pause
  - Winter: take the probe out of the soil, dry it, store it with the box above 5 degrees. ^winter-storage
  - Shipping outside Europe: no. The radio is only certified for the EU, Norway and Switzerland. ^no-shipping-outside

# Fernbox manual draft

- Quick start on one page, the rest online. Nobody reads page nine.
- Mounting
  - At eye height, not in direct sun, at least 50 cm from the pump ^mount-height
  - The cable must leave the box downwards, so that water drips off before the gland. ^cable-down
- Buttons
  - Left: next value. Right: change it. Both for three seconds: lock. ^button-lock
- The drop symbol
  - Steady: watering now ^drop-steady
  - Blinking: waiting for pairing ^drop-blinking
  - Crossed out: watering is paused until tomorrow ^drop-crossed
- Care
  - Wipe the solar panel with water every month in summer, pollen costs up to 30 % of the charge. ^panel-pollen
  - Never open the lid with a power tool, the screws are plastic. ^plastic-screws
- Disposal: battery out first, 6 screws, then the board goes to electronics recycling

# Fernbox certification

- Lab: Nordlab Prüftechnik, contact Ingrid Solheim ^cert-lab
  - Radio 4,800 euros, electrical safety 2,150, together three weeks ^cert-cost
  - They need two sealed units and one that is open and transmits all the time. ^cert-samples
- First round in March: failed. The cable of the pump worked like an antenna at 868 MHz. ^cert-failed
  - A ferrite ring for 18 cents solved it. ^cert-ferrite
- Second round in April: passed. Certificate number NL-26-0417-R ^cert-number
- New radio means new measurements: with Thread we have to go again, booked for 9 November. ^cert-thread-date
- Water protection: IP54 claimed. IP65 needs a different gland and costs 1.90 more per box. ^cert-ip

# Fernbox weekly notes spring

- 2026-03-17, Marta, Oskar, Priya. Ingrid from the lab called on Friday and we did not pass. Above 860 MHz the box is 7 dB too loud, but only while the pump is plugged in. Oskar thinks the pump cable picks up the signal and sends it out again. He will try a ferrite ring and a shorter cable, both by Thursday. The new date at the lab costs 900 euros, because they only charge for the part we repeat. Marta is not happy with the lid: after 30 openings the clips are worn. She wants to go back to screws, plastic ones, which cost four cents more and need a minute more during assembly. Agreed. Priya has the first eleven addresses for the pilot. Four of them have no Wi-Fi in the garden at all, so the settings page must work without a router. Oskar says that is already so, the box opens its own network for ten minutes after the button is pressed. We should write that on the first page, because everybody asks. Money: 41,300 euros in the account, and the enclosure mould takes 14,000 of it in April. The grant from the city is still open. If it does not come until May, we order 100 boards and not 250. ^weekly-march
- 2026-04-21, all, with Henk as a guest for the first half hour. Henk told us how he works: he looks at the plants at six in the morning and at nothing with a screen until lunch. He wants one sign on the box that he can read from the door. That is why the drop symbol gets twice as big. He also said that he does not trust the moisture value, because it differs between the two ends of a row, so he puts his finger in the soil anyway. After he left we spoke about the two dead units. The bootloader checks the battery only at the start of an update and not during it. Oskar changes that, and until then nobody gets an update below 30 percent. The city grant came: 25,000 euros, paid in two halves, the second one after a public event. Marta suggests an open workshop day in September in the yard, with soup. Priya looks for a date that does not collide with the harvest festival. Everyone reads the draft of the manual until next week and marks every sentence that a neighbour would not understand. ^weekly-april
- 2026-06-16, Oskar and Priya, Marta on the phone. Main topic: gateways. Six of fourteen pilot growers did not plug theirs in, because they thought it was a spare part. Two others put it in the cellar. Oskar measured what happens without it: the box keeps watering, but nobody sees a warning. Priya asked every grower which devices they have at home, and nine of eleven already own a hub that speaks Thread. Oskar needs four weeks to change the radio, and the antenna can stay. Decision next week, when Marta is back from Łódź. Second topic: the colour. Marta brought the figures from the roof, 71 degrees inside the grey one. White costs the same but shows dirt, and growers have dirty hands. We take white and add a cloth to the box. Third: Priya would like to stop answering mail on Sundays. We all agree, and the website will say Monday to Friday. ^weekly-june

# Fernbox shop and website

- Shop runs at Kaufladen, basic plan, 29 euros a month plus 1.4 % per sale ^shop-plan
- Discount codes
  - ALLOT10: ten percent for allotment clubs, valid until 31 December ^code-allot
  - SCHOOL25: a quarter off for schools, no end date ^code-school
- Most visited page: "Which plants suit automatic watering" ^top-page
- Photos: the picture with the wet hands sells better than the clean one, 3.1 against 1.9 percent. ^photo-hands
- Newsletter: 1,240 readers, first Tuesday of the month, opened by about half ^newsletter
- Returns: 30 days, buyer pays the postage unless the box is broken ^return-policy
- TODO New text for the frost mode page ^task-frost-text
- TODO Ask for permission to use the photo of the Westhof garden ^task-photo-permission
- DOING Translate the shop into Dutch ^task-dutch

# Fernbox ideas

- Rent boxes to schools for one season, 9 euros a month
- Rain sensor on the roof? cheap one 2.30, but one more cable
- A version for mushrooms: humidity counts, not soil. Two people asked. ^idea-mushrooms
- solar panel twice as big → winter without charging? ask marta re: wind load
- Sell the white cloth with the logo, haha
- Sound instead of light: a frog when the water tank is empty ^idea-frog
- Let the box learn when the sun reaches it instead of asking for the direction ^idea-sun-learning

# Open workshop day

- Date: Saturday 19 September, 11 to 17, in the yard ^openday-date
- 60 to 80 people expected. 94 came. ^openday-visitors
- Soup by Priya's aunt, 45 portions, gone by half past one ^openday-soup
- What people wanted to see: the inside of the box. Next time put an open one on every table. ^openday-lesson
- Rain plan was the bicycle garage, not needed
- Borrowed: 4 benches from the fire brigade, 2 tents from Westhof. All back on Monday. ^openday-borrowed
- Costs 610 euros, second half of the grant arrived on 2 October ^openday-costs
