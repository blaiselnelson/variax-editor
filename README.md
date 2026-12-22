# Variax Editor

An open-source editor for Line 6 Variax HD guitars: James Tyler Variax, Variax
Standard and Shuriken. The goal is a full replacement for Workbench HD.

**This first version only reads.** It identifies the guitar, shows its tuning
knob and all 60 stored presets, and saves a backup file. It can't change
anything stored on the guitar. It has been tested against a simulated guitar
and real captured messages, but not yet on a real instrument.

## Use it

You need Chrome or Edge on a computer (Safari and Firefox can't reach USB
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
