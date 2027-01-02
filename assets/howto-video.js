// Stage 1.44: short silent how-to videos. Nothing loads until the visitor presses play.
(() => {
  const SORRY = 'Your browser can’t play this video. The steps are written out on this page.';
  // Stage 1.51: the same videos on youtube.com/@QdotPDF. Only a link: nothing from YouTube loads on our pages.
  const YOUTUBE = {
    'merge-pdf': 'voYsl7RuDms', 'split-pdf': '9Cd7MS6NnCA', 'compress-pdf': 'xctx_vGHcbs', 'edit-pdf': 'JjUqqza3-Hk',
    'sign-pdf': 'NmDTfWqE3Yo', 'fill-pdf-forms': 'f-k9E4OhEq4', 'create-pdf': 'oAk0pTTjhC0', 'jpg-to-pdf': '2SsS6e4sEC8',
    'ocr-pdf': '5soNRLnQmnA', 'redact-pdf': 'lmxivgYWLyA', 'delete-pdf-pages': '3hxqk725hi0',
    // Second set, 27 Dec 2026. A tool without an id here simply shows no YouTube link.
    'pdf-to-word': 'n5zoVkS0m4Y', 'unlock-pdf': 'l5mTAzwgSnI', 'watermark-pdf': 'NbF5LNHifvk',
    'pdf-to-excel': 'OFdFMDqfqKc', 'protect-pdf': 'k7r5OE5u26c', 'add-page-numbers-to-pdf': 'kX7QPZ3Wz6E',
    'organize-pdf': 'UBpuaPKdOS4', 'crop-pdf': '7Hs41CE2lZE', 'word-to-pdf': 'DkuRxmwEBwc',
    // Third set, 29 Dec 2026.
    'excel-to-pdf': '3hakxxgQM3w', 'pdf-to-jpg': 'xCVxZFu1cr0', 'rotate-pdf': '4F6R79vRLUE',
    'extract-pdf-pages': '9AuhiyPWPTc', 'images-to-pdf': 'YL6Nr-1CSNQ',
    'png-to-pdf': '4uuELiUUHtQ', 'pdf-to-png': 'Plnd5s0mTnM', 'compare-pdf': 'NHlp3TIQ1lo', 'pdf-to-text': 'YLUoIjBPz8s',
    'text-to-pdf': 'tTbXq9RQ_jU', 'grayscale-pdf': 'Xto94SAQSB0', 'resize-pdf': 'MUlzKC5sB_U',
    'add-blank-page-to-pdf': 'nLHBlUeHq9A', 'multiple-pages-per-sheet': 'E9La8_yqgYM', 'booklet-pdf': 'KKFs8vR9Q3M',
    'flatten-pdf': 'BPxnyf_P0KE', 'pdf-metadata': 'wWyh9xXFvVE', 'webp-to-pdf': 'su87AQPfvJQ', 'pdf-to-webp': 'SomuKRQ9P20'
  };
  function youtubeLink(src) {
    const id = YOUTUBE[/([\w-]+)\.webm/.exec(src || '')?.[1]];
    if (!id) return null;
    const link = document.createElement('a');
    link.className = 'howto-youtube';
    link.href = 'https://www.youtube.com/watch?v=' + id;
    link.target = '_blank';
    link.rel = 'noopener';
    link.innerHTML = '<svg viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#f03"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>';
    link.append('Watch on YouTube');
    link.setAttribute('aria-label', 'Watch on YouTube (opens in a new tab)');
    return link;
  }
  function makeVideo(src, poster, label) {
    const video = document.createElement('video');
    video.controls = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (poster) video.poster = poster;
    video.setAttribute('aria-label', label || 'How-to video');
    const source = document.createElement('source');
    source.src = src;
    source.type = 'video/webm';
    video.append(source);
    const sorry = () => {
      const note = document.createElement('p');
      note.className = 'howto-video-sorry';
      note.textContent = SORRY;
      video.replaceWith(note);
    };
    source.addEventListener('error', sorry, { once: true });
    if (!video.canPlayType('video/webm')) setTimeout(sorry, 0);
    return video;
  }
  // Guide pages: the poster turns into the video in place.
  document.addEventListener('click', event => {
    const player = event.target.closest('a.howto-video-player');
    if (!player) return;
    event.preventDefault();
    const video = makeVideo(player.dataset.video || player.href, player.querySelector('img')?.src, player.dataset.title);
    video.className = 'howto-video-live';
    player.replaceWith(video);
    const link = youtubeLink(player.dataset.video || player.href);
    if (link) video.after(link);
    video.play?.().catch(() => {});
    video.focus();
  });
  // Tool pages: "Watch how it works" opens the same video in a small window.
  document.addEventListener('click', event => {
    const opener = event.target.closest('button.howto-watch');
    if (!opener) return;
    event.preventDefault();
    const dialog = document.createElement('dialog');
    dialog.className = 'howto-dialog';
    dialog.setAttribute('aria-label', opener.dataset.title || 'How-to video');
    const head = document.createElement('div');
    head.className = 'howto-dialog-head';
    const title = document.createElement('h2');
    title.textContent = opener.dataset.title || 'How it works';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'howto-dialog-close';
    close.setAttribute('aria-label', 'Close video');
    close.textContent = '×';
    close.onclick = () => dialog.close();
    head.append(title, close);
    const video = makeVideo(opener.dataset.video, opener.dataset.poster, opener.dataset.title);
    const note = document.createElement('p');
    note.className = 'howto-dialog-note';
    note.textContent = 'No sound. Sample files only. Your own files stay on your device.';
    const foot = document.createElement('div');
    foot.className = 'howto-dialog-foot';
    foot.append(note);
    const link = youtubeLink(opener.dataset.video);
    if (link) foot.append(link);
    dialog.append(head, video, foot);
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.onclose = () => { video.pause?.(); dialog.remove(); opener.focus(); };
    document.body.append(dialog);
    dialog.showModal();
    video.play?.().catch(() => {});
  });
})();
