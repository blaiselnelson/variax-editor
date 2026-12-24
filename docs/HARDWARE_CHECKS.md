# Checks for a real guitar

Do these in order, and stop at the first one that fails. After a failure, use
**Save connection log** and attach the file to an issue.

These work the same in the Mac app and in Chrome. If the app can't connect, try
the page in Chrome: that tells apart a fault in the app and one in the editor.

## Reading (safe, changes nothing)

1. **Connect guitar** shows the right model and a version number.
2. **Back up guitar** reads all 60 presets with no checksum warnings.
3. Names and banks match the guitar, and position 5 to 1 is in the right order.
   Turn the model knob and pickup switch to compare.
   The message after the backup says how many bodies and pickups your presets
   hold. With factory presets, 23 of 24 and 32 of 34 are expected. Write down
   both numbers, and which ones are greyed out. If a `WB2Base.ast` was ever opened
   on this computer, nothing is greyed out, but the numbers are still right.
4. For a preset with a known alternate tuning, the notes are on the right
   strings.
5. Volume, pickup levels and blend look the same as in Workbench HD, if you
   still have it.

## Storing (replaces a preset, so only after everything above passes)

Keep the backup file, and a second copy of it, somewhere safe. If you can, also
save a bundle from Workbench HD.

6. In Chrome, add `?untested-storing` to the address. In the Mac app, choose
   **Allow Storing on Guitar (Untested)…** from the **Guitar** menu and accept
   the warning. Then connect and back up again.
7. Change only the name of a preset in a Custom bank and click **Store on
   guitar**. It should report that it read the preset back.
8. Reconnect and back up again. Only that preset should differ.
9. While still connected, open the first backup file, select that preset and
   store it to put the original back.
10. Repeat with a volume change, a tuning, a 12-string and a swapped body, and
    listen to each one.
11. Copy a preset from the demo into your backup, store it and listen. It gets its
    sounds from your guitar's own presets.
12. If you have Workbench HD: repeat with a body from `WB2Base.ast`, then with a converted Workbench HD
    preset, and compare that with the same preset sent by Workbench HD.

## Without a guitar

These only need a computer with Workbench HD installed.

Done, with the files from a real copy:

- `WB2Base.ast` loads 24 bodies and 34 pickups, and pictures of all of them. They
  are still there after a restart and after the app's page is replaced.
- `FactoryPresets.bun` shows 60 presets with sensible names and settings, and an
  unchanged copy is identical.
- All 60 turn into guitar presets with a good checksum and the same settings,
  give or take 1% of rounding in the pitch shift mix of two of them.
- The first pickup is always a bridge pickup and the third a neck pickup.
- Line 6's firmware file 2.23 for the James Tyler Variax opens and shows 60 presets with
  good checksums, with the same bodies and pickups as `FactoryPresets.bun`. They bring
  23 bodies and 32 pickups.

Still to do:

- Wiring, Polarity and a slanted pickup's angle look the same in Workbench HD as
  here. Their meaning is inferred: see [PROTOCOL.md](PROTOCOL.md).
- A preset edited and saved here opens in Workbench HD with the same settings.
