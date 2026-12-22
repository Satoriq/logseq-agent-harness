# Home server

- Small fanless box under the stairs, name "otter", address 192.168.7.20 ^server-address
- Disks
  - Two 8 TB in a mirror, one older 4 TB for copies only ^server-disks
  - Disk 2 makes a clicking sound since August. Replacement is in the drawer, serial WD-7Q31-0088. ^server-clicking
- What runs on it
  - Photos, port 2283 ^server-photos-port
  - Recipes, port 9925 ^server-recipes-port
  - Tidepool as a third copy that is always on ^server-tidepool
- Copies
  - Every night at 02:30 to the old disk, every Sunday to the box at my parents' house ^backup-schedule
  - Restored one folder on 4 October, took 50 minutes for 120 GB ^backup-restore-try
- Power: 11 watts idle, about 29 euros a year ^server-power
- After a power cut it does not start by itself. Setting is in the BIOS under "AC recovery". ^server-ac-recovery
- Certificate runs out → the photos app on the phones says "cannot connect". Renew with `certbot renew`, then restart the proxy. ^server-certificate

# Docker notes

- Container can't see the file: the path on the left side of the colon must be absolute ^docker-volume-path
- `docker system df` shows what eats the disk, `docker builder prune` frees most of it ^docker-prune
- "exec format error" = image was built for the other processor, arm vs amd64 ^docker-exec-format
- Container stops at once: the main process went into the background. Run it in the foreground. ^docker-foreground
- healthcheck without `start_period` kills slow apps before they are up ^docker-healthcheck
- From inside a container the host is `host.docker.internal`, on Linux only with the extra_hosts line ^docker-host

# Python notes

- Threads don't make calculations faster, because only one runs at a time. For number work use processes. ^python-threads
- Default argument `[]` is shared between all calls. Use None. ^python-default-arg
- `zip(strict=True)` complains when the lists have different lengths ^python-zip
- Dates: always store with time zone, `datetime.now(timezone.utc)` ^python-utc
- Reading a 3 GB file: go line by line, never `.read()` ^python-big-file
- UnicodeDecodeError with files from the accountant: they are in cp1252 ^python-cp1252
- Virtual environment broken after a system upgrade: delete the folder and make it again, repairing takes longer ^python-venv

# CSS and web notes

- Element won't shrink inside flex: give it `min-width: 0` ^css-min-width
- Sticky header does not stick: some parent has `overflow: hidden` ^css-sticky
- 100vh is too tall on phones. `100dvh` follows the address bar. ^css-dvh
- z-index has no effect without a position, or inside another stacking context ^css-zindex
- Font jumps while loading: `size-adjust` in the fallback font ^css-font-jump
- Colour contrast: 4.5 to 1 for normal text, 3 to 1 for big ^css-contrast
- CORS error although the header is there: the failed answer (500) came without it. Fix the 500 first. ^cors-500

# Linux troubleshooting

- "No space left on device" but `df` shows room: out of inodes, `df -i`. It was a million tiny cache files. ^linux-inodes
- Laptop doesn't wake up from sleep: kernel parameter `mem_sleep_default=deep` ^linux-sleep
- Sound is gone after an update: `systemctl --user restart pipewire` ^linux-sound
- Too many open files: `ulimit -n 8192`, permanent in limits.conf ^linux-ulimit
- See why a service failed: `journalctl -u name -e` ^linux-journalctl
- SSH hangs after a while: `ServerAliveInterval 60` in the config ^ssh-keepalive
- "Permission denied (publickey)": wrong rights on the folder. 700 for .ssh and 600 for the key ^ssh-permissions

# Keyboard and editor

- Move a line up or down: Alt and arrow ^editor-move-line
- Several cursors: Cmd D takes the next same word, Cmd Shift L takes all of them ^editor-cursors
- Caps Lock is Escape when tapped and Control when held ^keyboard-capslock
- New keyboard: 42 keys, typing speed fell from 78 to 31 words a minute, back at 70 after five weeks ^keyboard-speed
- Clipboard history: Cmd Shift V

# Spreadsheet tricks

- Look up a value to the left: XLOOKUP, not VLOOKUP ^sheet-xlookup
- Numbers that arrive as text: multiply by 1 ^sheet-text-numbers
- Freeze the top row before you scroll, View menu
- Sum only visible rows after filtering: SUBTOTAL(109, …) ^sheet-subtotal

# Working with AI models

- Ask for the plan first and the code second. Saves a round. ^ai-plan-first
- Give one good example. It works better than five rules. ^ai-example
- Long chats get worse. Start again with a summary of what is decided. ^ai-long-chats
- Never paste customer names. ^ai-no-names
- It says "you are right" to everything. Ask what speaks against my idea. ^ai-agreeing

# API notes for the greenhouse box

- GET /state gives all readings as one JSON object, takes about 80 ms ^api-state
- POST /water with {"minutes": 3}. More than water.max_minutes gives 422. ^api-water-422
- 401 = no PIN in the header X-Fern-Pin ^api-401
- 409 while an update runs. Wait and try again after two minutes. ^api-409
- Not more than one request per second, or it drops the connection ^api-rate
