# Checks for a real guitar

Do these in order, and stop at the first one that fails. After a failure, use
**Save connection log** and attach the file to an issue.

## Reading (safe, changes nothing)

1. **Connect guitar** shows the right model and a version number.
2. **Back up guitar** reads all 60 presets with no checksum warnings.
3. Names and banks match the guitar, and position 5 to 1 is in the right order.
   Turn the model knob and pickup switch to compare.
4. For a preset with a known alternate tuning, the notes are on the right
   strings.
5. Volume, pickup levels and blend look the same as in Workbench HD, if you
   still have it.

## Storing (replaces a preset, so only after everything above passes)

Keep the backup file, and a second copy of it, somewhere safe. If you can, also
save a bundle from Workbench HD.

6. Add `?untested-storing` to the address, connect and back up again.
7. Change only the name of a preset in a Custom bank and click **Store on
   guitar**. It should report that it read the preset back.
8. Reconnect and back up again. Only that preset should differ.
9. While still connected, open the first backup file, select that preset and
   store it to put the original back.
10. Repeat with a volume change, a tuning, a 12-string and a swapped body, and
    listen to each one.
11. Repeat with a body from `WB2Base.ast`, then with a converted Workbench HD
    preset, and compare that with the same preset sent by Workbench HD.

## Without a guitar

These only need a computer with Workbench HD installed.

- Opening `WB2Base.ast` loads 24 bodies and 34 pickups.
- Opening `FactoryPresets.bun`, which comes with Workbench HD, shows 60 presets
  with sensible names and settings.
- In those presets, pickups named "Neck" appear in the neck place and "Bridge" in
  the bridge place. The order is inferred, not documented.
- A preset edited and saved here opens in Workbench HD with the same settings.
