# Variax Editor

An open-source editor for Line 6 Variax HD guitars: James Tyler Variax, Variax
Standard and Shuriken. The goal is a full replacement for Workbench HD.

![The editor, showing a guitar with its pickups, a row of bodies and knobs, in dark mode](docs/screenshot.png)

It can:

- identify the guitar and back up all 60 presets;
- edit presets from a backup on a drawing of the guitar: name, volume, tone, string levels, tuning and
  pitch shift, and swap bodies and pickups between presets;
- move and turn pickups, and change how they are wired and the parts behind the volume and tone knobs;
- change all five presets of a bank, or all six strings, together, and save your own tunings in the browser;
- open, edit and save Workbench HD files (`.whd`, `.bnk` and `.bun`);
- load all 24 bodies and 34 pickups from your own copy of Workbench HD, use
  them in a backup, and turn Workbench HD presets into guitar presets.

**It has not been tested on a real guitar yet**, only against a simulated one
and captured messages. Storing presets on the guitar is therefore switched off.
[docs/HARDWARE_CHECKS.md](docs/HARDWARE_CHECKS.md) lists what needs checking.

## Use it

The page is dark. **Light mode**, at the top right, changes that and is remembered.

To edit a file, build the page as below, open it and click **Open a file**.
No guitar is needed.

A backup only contains the bodies and pickups your presets use. For all of them,
also open `WB2Base.ast` from your own copy of Workbench HD. On a Mac, right-click
Workbench HD in Finder, choose **Show Package Contents** and look in
`Contents/Resources`. The file is read on your computer and not sent anywhere.
Don't share it: it belongs to Line 6. To move a Workbench HD preset into a
backup, select it, click **Copy**, open the backup and click **Paste**.

To read a guitar you need Chrome or Edge on a computer (Safari and Firefox can't reach USB
devices) and the Line 6 Variax USB Interface. No Line 6 software or driver is
needed.

1. Build the page as below, then open `dist/index.html` in Chrome.
2. Quit Workbench HD, Line 6 Central and Line 6 Monkey.
3. Connect the guitar, and plug a 1/4" cable into its output jack so it
   switches on.
4. Click **Connect guitar**, then **Back up guitar**.

Add `?demo` to the address to try it with a simulated guitar.

If something fails, **Save connection log** writes every message exchanged to
a text file. Please attach it to any bug report. Backups contain copies of the
guitar's factory sounds, so don't post those publicly.

## Develop

Needs Node 22 or newer.

```sh
npm install
npm run dev     # local server
npm test
npm run build   # one self-contained file: dist/index.html
```

[docs/PLAN.md](docs/PLAN.md) is the roadmap.
[docs/PROTOCOL.md](docs/PROTOCOL.md) describes how the guitar talks.

## Credits

This builds on the reverse engineering of two MIT-licensed projects:
[phulst/variax](https://github.com/phulst/variax) by Peter Hulst, which worked
out the USB interface and live control on a real JTV-59, and
[VariaxWorkbench](https://github.com/guirossibrum/VariaxWorkbench) by Guilherme
Rossi Brum, which documented how Workbench HD reads and stores presets.

MIT licensed. Unofficial, and not affiliated with Line 6 or Yamaha. Line 6,
Variax, James Tyler and Workbench are trademarks of their owners.
