# The ear

Nobody who works on this sound can hear it, so it is recorded and measured.

    node build.js
    mkdir -p /tmp/ear/new
    SCENE=sheet node .harness/ear/drive.mjs dist/cloudhauler.html /tmp/ear/new .harness/ear/rec.mjs
    node .harness/ear/compare.mjs sheet /tmp/ear/old /tmp/ear/new

Run it from the project folder: the driver serves the page from where it is run.

- `drive.mjs` opens the built game in headless Chrome (it needs Google Chrome in /Applications).
- `rec.mjs` taps the last node before the speaker and writes `<scene>.wav` and `<scene>.json`, the
  times each sound was set off. `SCENE` is `sheet` (every one shot, once), `beds` (engine and air)
  or `deck` (the deck's sounds).
- `compare.mjs <scene> <before dir> <after dir>` prints, for every sound: peak, the loudest tenth of
  a second, the median, where its energy is centred, its share under 250 Hz, between, and over
  2.5 kHz, and how different the two ears are.

`sound-test/index.html` plays the same recordings, before and after, for a person with ears.
The "wind:in" error the recorder prints is its own: it sets the event off without the river's name.

## Two soundscapes

The game has two: the recorded one (the default) and the synthesised one it falls back to.
`Q='?sound=synth'` in front of the `drive.mjs` line records the synthesised one from the same build.

    node .harness/ear/board.mjs sound-test original=/tmp/ear/old synth=/tmp/ear/synth recorded=/tmp/ear/samp

builds the listening page with one button per soundscape for every sound. The recordings the game
plays are packed from `assets/sounds` by `node tools/pack-sounds.mjs`; what is played for what is
`AUDIO.sampled` in `src/data.js`.
