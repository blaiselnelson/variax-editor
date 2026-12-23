# Plan

Goal: everything Workbench HD does for a Variax HD guitar, in open source that
keeps working after Line 6 stops supporting it.

## Shape

- **A web page, in TypeScript.** Chrome and Edge can talk to the USB interface
  directly, so there is no driver or installer. The build is a single HTML
  file that also works offline from a disk.
- **Risk:** it depends on Chromium's WebUSB. The code that touches it is one
  small file (`src/device/webusb.ts`).
- **The Mac app is the same page in Electron,** in `desktop/`. Electron brings
  Chrome's USB support along; the web view in macOS has none. The app only adds
  a window, a menu for the options in the address, and saving to Downloads.
  It is signed without an Apple account, so macOS warns the first time.
  `desktop/electron-builder.yml` says what to change once there is one.
  When it opens it looks for a newer version in this repository's releases, which
  only works while the repository is public. It never installs anything itself.
- **Nothing from Line 6 is included.** No artwork, firmware or factory sounds.
  The guitars are original drawings, in `src/app/guitar-art.ts`.
- **The layout follows Workbench HD:** presets on the left, the guitar with its
  pickups or strings beside it, bodies below, then the knobs.

## Steps

| Step | What you get | Done when |
| --- | --- | --- |
| 1. Read and back up (built, not tried on a guitar) | Identify the guitar, list presets and tunings, save a backup | A backup from a real guitar has 60 good checksums and names that match the guitar |
| 2. Live control | Switch models, change tuning, volume and tone; nothing saved | Changes are heard, and disappear on reselecting the model |
| 3. Store (built, switched off, not tried on a guitar) | Write a preset to a slot | One preset in a Custom slot is stored, read back identical, and put back |
| 4. Preset editing (built) | Name, volume, tone, pickups and their position, wiring and control parts, string levels, tunings, pitch shift | Edits match what Workbench HD writes for the same change |
| 5. Body and pickup swaps (built, import tested with the real sound file) | Build new guitars from the modelled parts | All 24 bodies and 34 pickups can be chosen |
| 6. Workbench HD files (built, the 60 factory presets open and save back unchanged) | Open and save its preset, bank and bundle files | Files round-trip byte for byte |

Every body and pickup comes from the user's own `WB2Base.ast`. They open it
once, and it is kept in their browser or app. Never add that file, or anything from it, to this project.

Workbench HD also has these, and this app doesn't yet:

- moving presets by dragging them in the list;
- reading and changing the tunings on the guitar's own tuning knob, which needs
  a guitar to test;
- saved Parallel Pitch settings.

Choices made here that Workbench HD may not share: linked strings move by the
same amount, Bank Link leaves names alone and switches off when you leave the
bank, and a pickup's usual volume and tone parts are the ones all factory
presets with that pickup use. No factory preset uses the two 89 pickups, so
those have none. Toaster Middle isn't used either, and gets the parts of the
other Toasters.

Firmware updates are out of scope: a failed one can brick the guitar.

## Rules for writing to the guitar

A mistake could damage presets, so:

1. Refuse to store anything until a complete backup of that guitar exists.
2. Store only to the Custom or User banks.
3. Read the slot back and compare every word, except the version stamp and
   checksum that the guitar rewrites. The guitar acknowledges a store
   even when it did not happen, so its acknowledgement proves nothing.
4. Keep the list of allowed messages explicit, as `src/protocol/guard.ts` does
   now, and never add firmware commands to it.
5. Keep storing switched off until the checks in
   [HARDWARE_CHECKS.md](HARDWARE_CHECKS.md) pass. `?untested-storing` in the
   address, or the Guitar menu of the Mac app, turns it on for that test.

## Open questions

- **Do the reads work on real hardware?** The preset read is documented from
  analysis of Workbench HD and firmware 2.23, not from a capture. Step 1
  answers this.
- **How does a store look on the wire?** The sequence is documented (see
  PROTOCOL.md). A capture of Workbench HD saving one preset would confirm it
  before step 3.

## Time limit

Workbench HD for Mac is an Intel app that runs through Rosetta. An owner on
[Line 6's forum](https://line6.com/support/topic/72347-will-workbench-hd-get-an-update-to-maintain-compatibility-in-2026/)
reports that it works on macOS 26 and expects macOS 27 to end that. Captures
and side-by-side comparisons need a working copy, so keep one Mac on macOS 26
or earlier, or a Windows PC.
