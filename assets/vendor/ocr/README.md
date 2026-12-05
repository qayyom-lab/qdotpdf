# Offline English OCR third-party assets

- Tesseract.js 6.0.1, Apache-2.0: https://www.npmjs.com/package/tesseract.js/v/6.0.1
- Tesseract.js-core 6.0.0 LSTM WASM, Apache-2.0: https://www.npmjs.com/package/tesseract.js-core/v/6.0.0
- @tesseract.js-data/eng 1.0.0 (4.0.0_best_int, Apache-2.0): https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0
- Tesseract English training data upstream: https://github.com/tesseract-ocr/tessdata_best

All files are the unmodified published distribution assets selected for English-only LSTM recognition. The first-run worker, compatible core variants and model all load from this folder; no CDN or network service is used during recognition. Upstream archive SHA-256:
4a208f2560a527ea9fc339ba2fdf125c13bca6638c194a149379601a1418d0ed  api.tgz
197b53b6bc42b7270c99b079e438992096d71a2b9b8237c6349491bd22fbd5a0  core.tgz
c9bddf2e2f0a214ac7918f3f4a3caf45e09ce8674fe26662ae7787ac8927f7bb  eng.tgz
