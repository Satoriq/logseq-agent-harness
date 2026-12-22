# Tidepool

- Tidepool is my weekend project: it keeps plain text folders in step between computers without a server in the middle. ^tidepool-what
- Why I started it: two laptops, one garden shed without internet, and too many files named "final (2)". ^tidepool-why
- Status: works for me and three friends. Not ready for anyone who has no backup. ^tidepool-status
- Licence: MPL 2.0, because companies may use it but have to give changes to these files back. ^tidepool-licence

# Tidepool design

- How are two edits of the same line handled? ^merge-question
  - Both stay. The later one goes on top and the other one is folded under it with the name of the computer. ^merge-answer
- Each computer keeps an append-only log of its changes. The folder can always be rebuilt from the logs. ^append-log
- Finding other computers
  - On the same network: mDNS, nothing to set up ^discovery-local
  - Elsewhere: a six-word phrase that is valid for ten minutes ^discovery-phrase
- Deleted files stay in the log for 45 days, so a computer that was away for a month cannot bring them back. ^tombstones
- Large files
  - Split into 256 KB pieces. Only the changed pieces travel. ^chunks
  - Video is skipped above 500 MB unless the folder has a file called `keep-video`. ^video-limit
- Why not use a CRDT library? The three I tried kept the whole history in memory: 900 MB for my notes folder. ^no-crdt

# Tidepool incidents

- 2026-05-17: everything on the old laptop was deleted ^incident-deleted
  - The clock of that laptop was set to 2019 after its battery died, so every other computer looked newer. ^incident-clock
  - Nothing was lost, because the log had it all. Restoring took 11 minutes. ^incident-restore
- 2026-06-02: the sync never finished on the train ^incident-train
  - The train's Wi-Fi rewrote every address to its login page, and we saved that page as if it were the answer. ^incident-portal
- 2026-08-09: 100 % processor load after opening the photo folder ^incident-cpu
  - Two programs were watching the same folder and each woke the other one up. ^incident-watchers
- 2026-09-27: a file with an accent in its name showed up twice ^incident-accent
  - macOS and Linux store the letter é in different ways. Names are now compared after normalising them. ^incident-normalise

# Tidepool commands

- Start from a clean state on one computer: `tidepool reset --keep-files` ^cmd-reset
- See what would be sent: `tidepool diff --outgoing` ^cmd-diff
- Pause during a video call: `tidepool pause 90m` ^cmd-pause
- Remove a computer that was stolen: `tidepool forget <name> --revoke` ^cmd-forget
- Environment variables
  - `TIDEPOOL_LOG=debug` writes to `~/.tidepool/debug.log` ^env-log
  - `TIDEPOOL_PORT` changes the port, 48211 by default ^env-port

# Git and shell notes

- Undo the last commit but keep the changes: `git reset --soft HEAD~1` ^git-undo
- Find which commit broke something: `git bisect start`, then mark one good and one bad commit ^git-bisect
- Get back a branch I deleted by mistake: look up the commit in `git reflog`, then `git branch name <commit>` ^git-reflog
- Which program is using a port: `lsof -nP -iTCP:3000 -sTCP:LISTEN` ^port-user
- Largest folders here: `du -sh * | sort -h | tail` ^largest-folders
- Rename many files: `for f in *.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done` ^rename-many
- Copy a folder and continue after an interruption: `rsync -avP source/ target/` ^rsync-resume

# Database notes

- An index on (customer, date) helps a query on customer alone, but not one on date alone. ^index-order
- `VACUUM` gives the space back only after everything that reads the old rows has finished. ^vacuum
- Slow for one customer only: the planner used a plan that was made for a small customer. Fixed by turning off generic plans for that query. ^slow-customer
- Backups that were never restored are not backups. I restore one on the first Sunday of each month. ^restore-drill
