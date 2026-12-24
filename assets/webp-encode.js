// Stage 1.52: makes real WebP files in browsers that can't (Safari). Loaded only when needed; runs on this device.
// Encoder: @jsquash/webp 1.5.0 (libwebp built to WebAssembly, Apache-2.0), see vendor/webp/LICENSE.
import createEncoder from './vendor/webp/webp_enc.js';

let ready;
const OPTIONS = {
  quality: 80,
  target_size: 0,
  target_PSNR: 0,
  method: 4,
  sns_strength: 50,
  filter_strength: 60,
  filter_sharpness: 0,
  filter_type: 1,
  partitions: 0,
  segments: 4,
  pass: 1,
  show_compressed: 0,
  preprocessing: 0,
  autofilter: 0,
  partition_limit: 0,
  alpha_compression: 1,
  alpha_filtering: 1,
  alpha_quality: 100,
  lossless: 0,
  exact: 0,
  image_hint: 0,
  emulate_jpeg_size: 0,
  thread_level: 0,
  low_memory: 0,
  near_lossless: 100,
  use_delta_palette: 0,
  use_sharp_yuv: 0,
};

export async function encodeWebp(canvas) {
  ready ??= createEncoder({ noInitialRun: true });
  const encoder = await ready.catch(error => { ready = null; throw error; });
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const out = encoder.encode(data, width, height, OPTIONS);
  if (!out) throw Error('This page could not be saved as WebP. Reduce the image scale and try again.');
  return new Blob([out], { type: 'image/webp' });
}
