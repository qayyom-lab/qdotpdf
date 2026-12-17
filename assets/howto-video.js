// Stage 1.44: short silent how-to videos. Nothing loads until the visitor presses play.
(() => {
  const SORRY = 'Your browser can’t play this video. The steps are written out on this page.';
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
    dialog.append(head, video, note);
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.onclose = () => { video.pause?.(); dialog.remove(); opener.focus(); };
    document.body.append(dialog);
    dialog.showModal();
    video.play?.().catch(() => {});
  });
})();
