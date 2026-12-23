# Kestrel refit {written: 2026-03-30}

- Goals
  - Live on board from 1 August 2026 ^k-goal
  - Stay under 14,000 in total ^k-goal-budget
  - I can repair everything myself, with ordinary tools ^k-goal-repair
- Current state ^k-state
  - 2026-05-03: The cabin is empty. The heater is paid but not fitted. We wait for the load calculation from [[Ines Duarte]] before we order the battery. {written: 2026-05-03} ^k-state-may
  - 2026-04-12: The survey is done and the hull is good. The old stove and both benches are out. {written: 2026-04-12} ^k-state-april
- Decisions ^k-decisions
  - Three solar panels of 120 W instead of four {written: 2026-04-23} ^k-dec-three-panels
    - Why: only 4.1 m of the roof are free between the hatches, and each panel needs 1.3 m {written: 2026-04-23} ^k-dec-three-why
    - Replaces: [[^k-dec-four-panels]] {written: 2026-04-23}
  - A diesel heater instead of the wood stove {written: 2026-04-16} ^k-dec-heater
    - Why: the stove needs 45 cm to the panelling, and we only have 38 cm {written: 2026-04-16} ^k-dec-heater-why
    - Rejected: a smaller stove, because it does not burn through the night {written: 2026-04-16} ^k-dec-heater-rejected
    - Replaces: [[^k-dec-stove]] {written: 2026-04-16}
  - Paint the hull with bitumen {written: 2026-04-14} ^k-dec-bitumen
    - Why: it is cheap, and I can do it myself {written: 2026-04-14}
    - Assumes: the boat comes out of the water every three years {written: 2026-04-14}
  - A lithium battery with 200 Ah {written: 2026-04-10} ^k-dec-battery
    - Why: half the weight of lead, and no gas {written: 2026-04-10}
  - Four solar panels of 120 W on the roof {written: 2026-04-07} ^k-dec-four-panels
  - Heat with a small wood stove {written: 2026-04-02} ^k-dec-stove
    - Why: dry heat, and it needs no electricity {written: 2026-04-02}
- Open questions ^k-questions
  - Where does the grey water go while we are moored? {written: 2026-04-12} ^k-q-grey-water
  - Is a generator allowed at the mooring in Lock Lane? {written: 2026-04-20} ^k-q-generator
- Tasks ^k-tasks
  - TODO Order the lithium battery {priority: High; written: 2026-04-12} ^k-t-battery
    - Only when [[Ines Duarte]] has sent the load calculation {written: 2026-04-12} ^k-t-battery-wait
  - TODO Cut the hole for the exhaust of the heater {written: 2026-04-20} ^k-t-exhaust
    - The template comes with the mounting kit, delivery on 20 May {written: 2026-05-06} ^k-t-exhaust-wait
  - TODO Varnish the locker doors {written: 2026-05-02} ^k-t-varnish
    - After sanding, two coats {written: 2026-05-02} ^k-t-varnish-coats
  - TODO Sand the locker doors {written: 2026-05-02} ^k-t-doors
  - DOING Insulate the wall behind the galley {written: 2026-04-20} ^k-t-galley
  - TODO Bring the steel tank to the scrap yard {written: 2026-05-04} ^k-t-scrap
  - TODO Renew the insurance of the boat {deadline: 2026-05-20; priority: High; written: 2026-04-28} ^k-t-insurance
    - The old one ends on 21 May {written: 2026-04-28} ^k-t-insurance-ends
  - TODO Pay the invoice of the yard {deadline: 2026-05-22; written: 2026-05-05} ^k-t-invoice
    - No extra costs until 1 June {written: 2026-05-05} ^k-t-invoice-late
  - DONE Take out the old stove {written: 2026-04-05} ^k-t-old-stove
  - DONE Book the survey {written: 2026-03-20} ^k-t-survey
- Notes ^k-notes
  - Roof: 4.1 m free between the hatches, 1.9 m wide, carries 180 kg {written: 2026-04-06} ^k-roof
  - Water tank: 300 litres, steel, rust at the botom seam {written: 2026-04-06} ^k-tank-old
- Problems and limitations ^k-problems
  - In the bow the ceiling is only 1.72 m high {written: 2026-04-05} ^k-low-bow
- Experiments and results ^k-experiments
  - Does the shower pump run from the small 12 V battery? {written: 2026-05-02} ^k-exp-pump
    - Plan: 20 minutes without the charger, then read the voltage {written: 2026-05-02} ^k-exp-pump-plan
  - Does the roof hatch stay dry without a new seal? {written: 2026-04-12} ^k-exp-hatch
    - Result: no, 30 ml of water after ten minutes with the hose {written: 2026-04-13} ^k-exp-hatch-result
- Pages ^k-pages
  - [[Kestrel electrics]]
  - [[Kestrel budget]]
  - [[Kestrel survey]]
  - [[Before the yard]]
- Instructions for the AI ^k-instructions
  - Lengths in metres and centimetres, money without pence ^k-instr-units

# Kestrel electrics {written: 2026-04-08}

- [[Ines Duarte]] counts with 3.5 hours of full sun a day in May, and with 1 hour in December ^k-sun-hours
- With the panels on the roof that is about 1,700 Wh a day in May ^k-solar-old
- What we use on a normal day, in Wh ^k-use
  - Fridge 480 ^k-use-fridge
  - Laptops 240 ^k-use-laptops
  - Heater fan 130 ^k-use-fan
  - Lights 90 ^k-use-lights
  - Water pump 60 ^k-use-pump
- All cables run behind the panelling, in grey conduit, 2.5 mm² ^k-cables
- The charger of the old boat gives 15 A. That is enough. ^k-charger
- Fuse box next to the stairs, so that I can reach it from outside ^k-fuse-box

# Kestrel budget {written: 2026-04-12}

- 14,000 for everything ^k-b-total
- Paid ^k-b-paid
  - Survey: 420 ^k-b-survey
  - Three solar panels: 285 {written: 2026-04-24} ^k-b-panels
  - Diesel heater: 1,150 {written: 2026-04-28} ^k-b-heater
  - Water tank, plastic, 300 litres: 640 {written: 2026-05-04} ^k-b-tank
  - Deposit for the yard: 600 {written: 2026-05-05} ^k-b-yard
- Planned ^k-b-planned
  - Battery: about 1,900 ^k-b-battery
  - Hull and yard: about 2,200 ^k-b-hull
  - Kitchen: about 1,500 ^k-b-kitchen

# Kestrel survey {written: 2026-03-30}

- By Hugh Pallister, 30 March, two hours ^k-survey-who
- Hull: 5.2 mm at the stern, 5.9 mm at the bow. At least 4 mm are needed. ^k-survey-hull
- From the place for the stove to the panelling: 38 cm ^k-survey-wall
- Anodes: half gone. Change them when the boat is out of the water. ^k-survey-anodes
- Gas locker: the drain is blocked ^k-survey-gas
- Bow hatch: 56 cm wide ^k-survey-hatch
- The next survey is due in five years ^k-survey-next

# Before the yard {written: 2026-05-05}

- [[Tom Achterberg]] takes the boat out of the water on Monday, 1 June, at 8:00 ^y-date
- What he needs from us before that ^y-needs
  - The insurance paper: one week before ^y-paper
  - The stern locker empty: two days before ^y-locker
  - The gas bottles off the boat: the day before ^y-gas
  - The water tank empty: the day before ^y-water
- He brings the blocks, the ladder and the pressure washer ^y-tom-brings
- The boat stands in the yard for five days ^y-days

# Kestrel ideas {written: 2026-04-26}

- Magnetic strip for the kitchen knives ^i-knives
- Lamp on a rail over the bed ^i-lamp
- Net for the ropes at the stern ^i-net
- Drawer for spices next to the cooker ^i-spice
- Box for wet boots outside, at the front step ^i-boots
- Curtain instead of a door for the bedroom ^i-curtain
- Hooks for cups under the kitchen shelf ^i-cups
- Planter with herbs on the roof ^i-planter
- Bookshelf over the bed with a rail, so that nothing falls ^i-books
- A lid for the sink, so that I have more room for cooking ^i-sink
- Solar lamp outside at the bow ^i-bow-lamp
- Warm rug in front of the bed ^i-rug
