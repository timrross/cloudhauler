# Cloud Hauler

A browser arcade game: fly a steam cargo airship between the docks of a gas giant, mine the sky, and keep the
drifters off your hold.

**Play it:** https://timrross.github.io/cloudhauler/

Add `?sound=synth` to the address for the synthesised soundscape in place of the recorded one.

## Working on it

```
npm install
npm run dev       # serve the source
npm run build     # one self-contained file: dist/cloudhauler.html
npm run verify    # save checks, sky checks, trials and a 300 trip soak
npm run deploy    # build, and publish that file to GitHub Pages
```

The game is three.js and nothing else at run time. The build is a single HTML file that also runs from `file://`.

## Credits

The recordings are CC0 or public domain; each is credited in [assets/sounds/LICENSE.md](assets/sounds/LICENSE.md).
