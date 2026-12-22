# Plan

Goal: everything Workbench HD does for a Variax HD guitar, in open source that
keeps working after Line 6 stops supporting it.

## Shape

- **A web page, in TypeScript.** Chrome and Edge can talk to the USB interface
  directly, so there is no driver or installer. The build is a single HTML
  file that also works offline from a disk.
- **Risk:** it depends on Chromium's WebUSB. The code that touches it is one
  small file (`src/device/webusb.ts`), so a desktop wrapper could replace it.
- **Nothing from Line 6 is included.** No artwork, firmware or factory sounds.

## Steps

| Step | What you get | Done when |
| --- | --- | --- |
| 1. Read and back up (this version) | Identify the guitar, list presets and tunings, save a backup | A backup from a real guitar has 60 good checksums and names that match the guitar |
| 2. Live control | Switch models, change tuning, volume and tone; nothing saved | Changes are heard, and disappear on reselecting the model |
| 3. Restore | Write a backed-up preset to a slot | One preset in a Custom slot is stored, read back identical, and put back |
| 4. Preset editing | Pickups, volume and tone controls, string levels, tunings, pitch shift | Edits match what Workbench HD writes for the same change |
| 5. Body and pickup swaps | Build new guitars from the modelled parts | See the open question below |
| 6. Workbench HD files | Open and save its preset, bank and bundle files | Files round-trip byte for byte |

Firmware updates are out of scope: a failed one can brick the guitar.

## Rules for writing to the guitar

These apply from step 3, where a mistake could damage presets:

1. Refuse to store anything until a complete backup of that guitar exists.
2. Try every new write on a preset in a Custom bank first.
3. Read the slot back and compare every byte. The guitar acknowledges a store
   even when it did not happen, so its acknowledgement proves nothing.
4. Keep the list of allowed messages explicit, as `src/protocol/guard.ts` does
   now, and never add firmware commands to it.

## Open questions

- **Do the reads work on real hardware?** The preset read is documented from
  analysis of Workbench HD and firmware 2.23, not from a capture. Step 1
  answers this.
- **Where do body and pickup sounds come from?** Workbench HD copies them from
  its own data files, which can't be shipped here. Likely answers are to reuse
  parts already in the user's own presets, or to read the user's own installed
  copy of Workbench HD.
- **How does a store look on the wire?** The sequence is documented (see
  PROTOCOL.md). A capture of Workbench HD saving one preset would confirm it
  before step 3.

## Time limit

Workbench HD for Mac is an Intel app that runs through Rosetta. An owner on
[Line 6's forum](https://line6.com/support/topic/72347-will-workbench-hd-get-an-update-to-maintain-compatibility-in-2026/)
reports that it works on macOS 26 and expects macOS 27 to end that. Captures
and side-by-side comparisons need a working copy, so keep one Mac on macOS 26
or earlier, or a Windows PC.
