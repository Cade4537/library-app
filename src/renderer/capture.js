// 0.24.0: the capture card window. Shows a USB HDMI capture device (an Xbox, PlayStation, Switch or
// anything else plugged into it) with its sound, as close to live as Windows allows. Picks the
// capture card by itself, remembers your choices, and never sends the picture anywhere.

const $ = (id) => document.getElementById(id);
const v = $('v');
const prefs = {
  get(k, d) { try { const x = localStorage.getItem(`cap.${k}`); return x == null ? d : JSON.parse(x); } catch { return d; } },
  set(k, val) { try { localStorage.setItem(`cap.${k}`, JSON.stringify(val)); } catch {} },
};
// Names capture cards use. Webcams are only picked if nothing like this is plugged in.
const CAPTURE = /capture|cam ?link|hdmi|elgato|avermedia|live gamer|uvc|usb3|usb video|video ?grabber|4k|game|razer ripsaw|magewell|ezcap|genki|hagibis|mirabox/i;
const WEBCAM = /webcam|integrated|facetime|c9\d\d|brio|kiyo|hd pro|face/i;
let stream = null;

function show(title, text, { spin = false, retry = false } = {}) {
  $('msg').hidden = false;
  $('spin').hidden = !spin;
  $('msgT').textContent = title;
  $('msgP').textContent = text || '';
  $('retry').hidden = !retry;
}
function hide() { $('msg').hidden = true; }

async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return { video: all.filter((d) => d.kind === 'videoinput'), audio: all.filter((d) => d.kind === 'audioinput') };
}

function pickVideo(list) {
  const saved = prefs.get('device', '');
  return list.find((d) => d.deviceId === saved)
    || list.find((d) => CAPTURE.test(d.label) && !WEBCAM.test(d.label))
    || list.find((d) => !WEBCAM.test(d.label))
    || list[0];
}

// The capture card's own sound input: same hardware group, else a name that matches.
function pickAudio(list, cam) {
  if (!cam) return null;
  const words = cam.label.toLowerCase().replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => w.length > 2);
  return list.find((a) => a.groupId && a.groupId === cam.groupId)
    || list.find((a) => words.some((w) => a.label.toLowerCase().includes(w)))
    || list.find((a) => CAPTURE.test(a.label) && !/microphone array|realtek|headset|steelseries|arctis|hyperx|blue yeti|webcam/i.test(a.label))
    || null;
}

function stop() {
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  v.srcObject = null;
}

async function start() {
  stop();
  show('Looking for your capture card', '', { spin: true });
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { show('Capture is not available', 'This window cannot use video devices.', { retry: true }); return; }
  try {
    // Device names are only shown once a device has been opened, so open any first if needed.
    let { video, audio } = await devices();
    if (video.length && !video[0].label) {
      const tmp = await navigator.mediaDevices.getUserMedia({ video: true });
      tmp.getTracks().forEach((t) => t.stop());
      ({ video, audio } = await devices());
    }
    if (!video.length) { show('No capture card found', 'Plug the capture card into a USB 3 port (usually blue), connect your console to its HDMI in, then try again.', { retry: true }); return; }
    const cam = pickVideo(video);
    const mic = pickAudio(audio, cam);
    fillDevices(video, cam);
    const [w, hgt, fps] = String(prefs.get('mode', '1920x1080x60')).split('x').map(Number);
    $('mode').value = `${w}x${hgt}x${fps}`;
    stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: { exact: cam.deviceId }, width: { ideal: w }, height: { ideal: hgt }, frameRate: { ideal: fps }, resizeMode: 'none' },
      // Game sound as it comes: no echo cancelling, noise removal or level changes.
      audio: mic ? { deviceId: { exact: mic.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 } : false,
    });
    v.srcObject = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => show('The capture card disconnected', 'Check its USB cable, then try again. It reconnects by itself when plugged back in.', { retry: true }));
    applyVolume();
    await v.play().catch(() => {});
    hide();
    describe(mic);
    sizeNative();
    sharpenOn();
  } catch (e) {
    const n = e && e.name;
    if (n === 'NotReadableError' || n === 'TrackStartError') show('The capture card is busy', 'Another program is using it, like OBS, Discord or the capture card\'s own app. Close it there, then try again.', { retry: true });
    else if (n === 'OverconstrainedError') { prefs.set('mode', '1920x1080x60'); show('That resolution did not work', 'Switched back to 1080p 60. Try again.', { retry: true }); }
    else if (n === 'NotAllowedError') show('Windows blocked the capture card', 'Open Windows Settings, Privacy & security, Camera, and turn on camera access for desktop apps. Capture cards count as cameras there.', { retry: true });
    else show('The capture card did not start', (e && e.message) || 'Unplug it, plug it back in, then try again.', { retry: true });
  }
}

function fillDevices(video, cam) {
  const sel = $('dev');
  sel.replaceChildren(...video.map((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Video device ${i + 1}`; o.selected = d.deviceId === cam.deviceId; return o; }));
}

let lastMic = null;
function describe(mic, keep) {
  if (keep) mic = lastMic; else lastMic = mic;
  const t = stream && stream.getVideoTracks()[0];
  if (!t) return;
  const s = t.getSettings();
  const res = s.height ? `${s.height >= 2160 ? '4K' : `${s.height}p`} ${Math.round(s.frameRate || 0)}` : '';
  $('info').textContent = [res, mic ? '' : 'no sound found'].filter(Boolean).join(' · ');
  $('info').title = mic ? `Sound from ${mic.label}` : 'No sound input matched the capture card. Its sound may be set up as a separate device in Windows Sound settings.';
}

function applyVolume() {
  const vol = prefs.get('volume', 100);
  const muted = prefs.get('muted', false);
  v.volume = vol / 100;
  v.muted = muted;
  $('vol').value = vol;
  $('mute').textContent = muted ? 'Sound off' : 'Sound on';
  $('mute').classList.toggle('on', muted);
}

$('dev').addEventListener('change', () => { prefs.set('device', $('dev').value); start(); });
$('mode').addEventListener('change', () => { prefs.set('mode', $('mode').value); start(); });
$('vol').addEventListener('input', () => { prefs.set('volume', Number($('vol').value)); if (prefs.get('muted', false) && Number($('vol').value) > 0) prefs.set('muted', false); applyVolume(); });
$('mute').addEventListener('click', () => { prefs.set('muted', !prefs.get('muted', false)); applyVolume(); });
$('retry').addEventListener('click', start);

// ---------- 0.25.0: sharper picture ----------
// Cheap capture cards soften edges (compression, and the card's own scaling). This redraws each frame
// on the graphics card with contrast adaptive sharpening (the idea behind AMD's CAS): it sharpens
// soft detail more than edges that are already crisp, so text pops without halos. About one frame of
// work for the GPU, and it waits for each new frame from the card, so it adds no extra delay.
const c = $('c');
let gl = null, prog = null, tex = null, uAmt = null, uPx = null, frameCb = 0;
function glSetup() {
  gl = c.getContext('webgl', { alpha: false, antialias: false, desynchronized: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) return false;
  const vs = 'attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }';
  const fs = `precision mediump float; varying vec2 uv; uniform sampler2D t; uniform vec2 px; uniform float amt;
    void main(){
      vec3 e = texture2D(t, uv).rgb;
      vec3 b = texture2D(t, uv + vec2(0., -px.y)).rgb, d = texture2D(t, uv + vec2(-px.x, 0.)).rgb;
      vec3 f = texture2D(t, uv + vec2(px.x, 0.)).rgb, h = texture2D(t, uv + vec2(0., px.y)).rgb;
      vec3 mn = min(min(min(d, e), min(f, b)), h), mx = max(max(max(d, e), max(f, b)), h);
      vec3 amp = sqrt(clamp(min(mn, 2. - mx) / max(mx, 1e-4), 0., 1.));
      vec3 w = amp * -mix(.125, .2, amt);
      vec3 col = (b * w + d * w + f * w + h * w + e) / (1. + 4. * w);
      gl_FragColor = vec4(clamp(col, 0., 1.), 1.);
    }`;
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return false; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
  uAmt = gl.getUniformLocation(prog, 'amt'); uPx = gl.getUniformLocation(prog, 'px');
  return true;
}
function draw() {
  frameCb = 0;
  const amt = prefs.get('sharpen', 40) / 100;
  if (!amt || !v.videoWidth) { sharpenOn(); return; }
  if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; gl.viewport(0, 0, c.width, c.height); }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
  gl.uniform1f(uAmt, amt); gl.uniform2f(uPx, 1 / c.width, 1 / c.height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  frameCb = v.requestVideoFrameCallback(draw);
}
// Shows the sharpened picture when sharpening is above 0 and WebGL works, the plain video otherwise.
function sharpenOn() {
  const amt = prefs.get('sharpen', 40);
  $('sharp').value = amt;
  const on = amt > 0 && v.videoWidth > 0 && (gl || glSetup());
  c.hidden = !on;
  v.classList.toggle('under', !!on);
  if (on && !frameCb && v.requestVideoFrameCallback) frameCb = v.requestVideoFrameCallback(draw);
  if (!on && frameCb && v.cancelVideoFrameCallback) { v.cancelVideoFrameCallback(frameCb); frameCb = 0; }
}
$('sharp').addEventListener('input', () => { prefs.set('sharpen', Number($('sharp').value)); sharpenOn(); });

// Pixel exact: the picture at its real size, every capture pixel on one screen pixel. With Windows
// display scaling (125%, 150%) a "full size" picture would otherwise still be stretched.
function sizeNative() {
  const on = prefs.get('native', false);
  document.body.classList.toggle('native', on);
  $('native').classList.toggle('on', on);
  const w = v.videoWidth || 1920, hh = v.videoHeight || 1080;
  document.body.style.setProperty('--nw', `${w / devicePixelRatio}px`);
  document.body.style.setProperty('--nh', `${hh / devicePixelRatio}px`);
}
$('native').addEventListener('click', () => { prefs.set('native', !prefs.get('native', false)); sizeNative(); });
v.addEventListener('resize', () => { sizeNative(); describe(null, true); });
matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', sizeNative);

const toggleFull = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen().catch(() => {}); };
$('full').addEventListener('click', toggleFull);
v.addEventListener('dblclick', toggleFull);
c.addEventListener('dblclick', toggleFull);
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.key === 'F11' || e.key === 'f') { e.preventDefault(); toggleFull(); }
  else if (e.key === 'm' || e.key === 'M') $('mute').click();
  else if (e.key === 'n' || e.key === 'N') $('native').click();
});

// The bar and the pointer get out of the way while you play.
let idleT = 0;
const wake = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (!$('bar').matches(':hover') && !$('bar').contains(document.activeElement)) document.body.classList.add('idle'); }, 2500); };
for (const ev of ['mousemove', 'mousedown', 'keydown']) document.addEventListener(ev, wake);
wake();

// Plugging the card in (or out) while this is open.
navigator.mediaDevices && navigator.mediaDevices.addEventListener('devicechange', () => {
  const live = stream && stream.getVideoTracks().some((t) => t.readyState === 'live');
  if (!live) start();
});
start();
