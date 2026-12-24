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

## Get the Mac app

The app works on Apple silicon and Intel Macs with macOS 13 or newer, and
doesn't need Chrome. Download the `.dmg` from the
[latest release](https://github.com/blaiselnelson/variax-editor/releases/latest),
open it and drag Variax Editor to Applications.

It isn't signed with a paid Apple account, so macOS blocks it the first time:

1. Open Variax Editor. When macOS says it can't check the app, click **Done**,
   not **Move to Trash**.
2. Open **System Settings**, then **Privacy & Security**. Scroll down to the
   message about Variax Editor and click **Open Anyway**.
3. Click **Open Anyway** or **Open** again when asked, and enter your password if
   macOS wants it.

After that it opens normally, and keeps itself up to date from version 0.3.0 on.
When it opens, it asks GitHub for a newer version, downloads it, and starts it
the next time you open the app. It never restarts by itself. Only updates signed
with this project's key are installed, and if a new version doesn't start, the
one before it runs instead. Nothing about you or your presets is sent.

Now and then the browser engine inside the app needs replacing. That can't
install itself: the app then shows a download button, and you repeat the steps
above. The first time you save, macOS may ask to use your Downloads folder: click **Allow**.

Reading a real guitar with the app hasn't been tried yet. If it fails, use the
page in Chrome instead.

## Use it

The page is dark. **Light mode**, at the top right, changes that and is remembered.

The editor opens with demo presets, so you can try everything without a guitar
or a file. **Open a file** opens a backup, or a Workbench HD preset, bank or bundle.

You don't need Workbench HD. The sounds of the bodies and pickups come from your
own guitar: its presets contain them, and backing it up adds them to the editor.
The factory presets should hold 23 of the 24 bodies and 32 of the 34 pickups.
Any that none of your presets use are greyed out. The sounds are kept in the app
or browser on your computer, and not sent anywhere.

To move a preset from the demo or a Workbench HD file into a backup, select it,
click **Copy**, open the backup and click **Paste**. **Edit labels** below the
bodies lets you give any body or pickup your own name.

If all presets of a used guitar were replaced, most sounds are gone from it. To
get them back, open a backup from another owner, or Line 6's firmware file for the
James Tyler Variax (`.vxf`). The app only reads the 60 factory presets from that
file. It never sends firmware to a guitar.

If you do have Workbench HD, opening its `WB2Base.ast` file once adds all its
sounds, and shows its photos of the guitars and pickups instead of the drawings.
It is in the program's `Contents/Resources`. The app keeps a copy on your
computer, which updates leave alone. Don't share that file, your backups or
screenshots with those photos in public: they belong to Line 6.

To read a guitar you need the Mac app, or Chrome or Edge on a computer (Safari and Firefox
can't reach USB devices), and the Line 6 Variax USB Interface. No Line 6 software or driver is
needed.

1. Open the Mac app. Or build the page as below and open `dist/index.html` in Chrome.
2. Quit Workbench HD, Line 6 Central and Line 6 Monkey.
3. Connect the guitar, and plug a 1/4" cable into its output jack so it
   switches on.
4. Click **Connect guitar**, then **Back up guitar**.

To try it with a simulated guitar, add `?demo` to the address, or click **try a
simulated guitar** on the first screen.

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

The Mac app is in `desktop/`, and shows the page you built last:

```sh
cd desktop
npm install
npm start       # run it
npm run dmg     # build the .dmg, on a Mac
```

To release a new version, change the version in `desktop/package.json` (with
`npm version <number> --no-git-tag-version`) and describe it in
`desktop/release-notes.md`. Once that is merged, GitHub builds it, tries it and
publishes it, and installed apps update themselves.

An update replaces `main.js`, `releases.js` and the page, not Electron,
`boot.js` or `signed.js`. If a version needs a change to one of those, also raise
`ENGINE` in `desktop/signed.js`: installed apps then offer the new `.dmg`.

Updates are signed with a private key that only the release job can use:
`MAC_APP_UPDATE_KEY` in the GitHub environment `mac-app-release`, which only accepts
`trunk`. Its public half is `desktop/update-key.pem`. If the private key is lost
or leaks, make a new pair; everyone then has to install the next `.dmg` by hand.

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
