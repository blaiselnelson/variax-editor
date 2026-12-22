# Protocol notes

What this app relies on, where it comes from, and how sure we are. Sources:

- **[P]** [phulst/variax](https://github.com/phulst/variax/blob/main/docs/PROTOCOL.md):
  tested on a real JTV-59, with USB captures of Workbench HD.
- **[W]** [VariaxWorkbench](https://github.com/guirossibrum/VariaxWorkbench/blob/main/docs/reference/jtv-wire-transactions.md):
  analysis of Workbench HD 2.15, and of firmware 2.23 run in an emulator. Not
  checked on a guitar.

The two were worked out separately and agree wherever they overlap: the
address of the name, the string tuning, the tuning switch and the pitch flags.
The 60 pitch filter words in [P]'s capture also have the same SHA-256 as the
defaults that [W] found inside Workbench HD.

## USB

Vendor `0e41`, product `534d`, interface 0, alternate setting 1. Plain MIDI
bytes in packets of up to 32, out on endpoint `01`, in on `82`. The first
message after connecting can be lost, so the identity request is repeated until
answered. The interface answers that one itself, even with the guitar off. [P]

## Messages that only read

Line 6 messages start `F0 00 01 0C 07 05` and end `F7`. Only the body is shown.

| Body | Purpose | Reply | Source |
| --- | --- | --- | --- |
| `F0 7E 7F 06 01 F7` (whole message) | Identify | Version digits, `0223` for 2.23 | [P] on hardware |
| `2A 01` | Open the session. Temporary, not stored | None | [P] on hardware, [W] |
| `18 00 00` | Guitar type | One byte, without repeating `18` | [W] |
| `1B` slot | Tuning knob position 1-11 | Six pitches, 18-character name | [P] captured |
| `57` | Guitar-wide string levels | Six words | [W] |
| `21` slot start end | Bytes of a stored preset, 0-59 | Below | [W] |

`src/protocol/guard.ts` blocks anything else, apart from the two storing
messages below, which have a separate check. It compares whole messages,
because `18 55` *changes* the guitar type and an unchecked slot or range could
read past the end of a table.

Guitar types: 0 and 3 JTV-59, 1 JTV-69, 2 JTV-89, 4 JTV-89F, 5 Standard,
6 Shuriken SR270, 7 Shuriken SR250. [W]

## Encodings

- A **word** is 24 bits, sent as six 4-bit values, lowest first.
- A **pitch** is a signed word where 2^23 is one octave, high E string first.
- **Names** are six words of three characters, first character highest.
- **Preset data** in a `21` reply packs 7 bytes into 8: seven low halves, then
  a byte of their top bits, the first byte's in bit 6.

## Reading a preset

Four requests, for bytes `000-332`, `333-665`, `666-998` and `999-CCB`. Each
reply repeats the slot, start and end, gives the size `CCC`, then 819 bytes
packed as 936: 963 bytes in all.

Firmware up to 2.00 used a different command, `44`, which this app doesn't
send. An older guitar will identify itself but not answer the preset read.

## Preset layout

1,092 words, little-endian. Known positions, from [W] unless marked:

| Word | Contents |
| --- | --- |
| 1 | Flags. Pitch shift is on when both bits of `080010` are set [P] [W] |
| 36 | Saved tone: low byte is position / 255; bit 8 set means not saved |
| 680-685 | Pitch shift per string |
| 686-751 | Pitch shift filters |
| 752-763 | Pitch shift mix per string: dry, then wet [P] [W] |
| 771-773 | Pickup levels, scaled by 1/16 |
| 851-856 | Name [P] [W] |
| 875 | Preset volume, scaled by 1/2 |
| 905-997 | Three pickup models |
| 998 | Which pickups are on: 1, 2, 3, then 4 = 1+2, 5 = 1+3, 6 = 2+3 |
| 767-770 | Version stamp, rewritten by the guitar on store |
| 999-1005 | Volume and tone control parts |
| 1011-1022 | Pickup position and angle |
| 1052-1057 | String tuning [P] [W] |
| 1058 | String tuning on or off [P] [W] |
| 1059-1064 | String levels |
| 1066-1067 | Blend: modelled sound, then magnetic pickups |
| 1069 | Body model |
| 1091 | Checksum: sum of all other words, cut to 24 bits |

The rest comes from the body model and isn't decoded.

Levels are linear gains, where 2^23 is 1.0 before the scaling noted above.
Values for each string run from high E to low E.

## Storing a preset (switched off, not tried on a guitar)

1. `43`, count `1092`, offset `0`, then every word: 6,572 bytes. This fills the
   guitar's working copy. It answers `71`, or `66` if it refuses.
2. `61` slot stores the working copy. It answers `71` **even when it stored
   nothing**, so this app reads the slot back.

The guitar rewrites words 767-770 and the checksum as it stores. [W]

## Workbench HD files

IFF files with big-endian values: `FORM WB2P` is a preset (`.whd`), `WB2K` a
bank of 5 (`.bnk`) and `WB2B` a bundle of 12 banks (`.bun`). A preset has one
`LIST` per group of settings, holding `PARM` chunks of index, type (0 integer,
1 float) and value. Its name is `INAM` in `LIST META`. This app changes only the
values that were edited and keeps every other byte. [W]

## Workbench HD's sounds

`WB2Base.ast` is a similar file, `FORM WB2A`, but without filler bytes after
odd lengths. Each `LIST MDEF` is one body or pickup: `MINF` starts with its
Workbench HD number, and `MDAT` has a 16-byte header and then little-endian
32-bit words. A body is a whole 1,092-word preset. A pickup is its number on
the guitar, then the 29 words of its block. [W]

To turn a Workbench HD preset into a guitar preset, take the body, put in the
standard pitch filters unless it is a 12-string (word 1 has the pitch flags),
add the pickups, then write every setting. Settings that this app doesn't
interpret are copied:

| Setting | Words | Form |
| --- | --- | --- |
| `BODY` 1-4, 7, 8 | 1000-1003, 1005, 999 | Whole number |
| `PUP1`-`PUP3` 2, position | 1011, 1013, 1015 | Float in two words |
| `PUP1`-`PUP3` 3, angle | 1017, 1019, 1021 | Float in two words |

The number formats give the same words as [W]'s reference script for 4,000
random values.
