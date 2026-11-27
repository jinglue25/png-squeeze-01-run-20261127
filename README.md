# PNG Squeeze — smallest lossless PNG

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/jinglue25/png-squeeze-01-run-20261127/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/jinglue25/png-squeeze-01-run-20261127/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

An original, deterministic lossless PNG compressor using only Node built-ins. It compares an exact RGBA palette (when at most 256 colours exist), greyscale or greyscale-alpha when possible, and RGB or RGBA. Each row chooses among all five PNG filters using the smallest sum of absolute signed filtered bytes, computed together in one pass. A fixed-Paeth RGBA encoding provides another candidate. All candidates use zlib level 9 with memLevel 9; the smallest complete PNG wins, with the first candidate winning ties. Colours in fully transparent pixels are preserved. Output uses 8-bit samples, no interlacing, correct chunk CRCs, and no metadata.

## Run it

Requires Node 22 with native TypeScript stripping enabled (or a newer Node version).

```sh
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts
```

The defaults are `/input` and `/output`. Input subdirectories are visited in sorted order; each must contain an 8-bit, non-interlaced RGBA `image.png`. All five input row filters are supported. A missing or undecodable image throws an error identifying its instance. The compressed image is written to the matching output subdirectory.
