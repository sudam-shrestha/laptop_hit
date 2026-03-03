const micBtn = document.getElementById('micBtn');
const status = document.getElementById('status');
const sound = document.getElementById('sound');
const bars = document.querySelectorAll('.bar');

let audioContext;
let analyser;
let dataArray;
let isListening = false;
let lastTrigger = 0;

// ── Tunable settings ───────────────────────────────────────
let THRESHOLD_BASE = 45;          // fallback
const ONSET_MARGIN = 35;          // how much louder than previous frame to count as "hit onset"
const DETECTION_BINS = 45;          // look at low-mid freqs (0–~800–1000 Hz depending on sample rate)
const COOLDOWN_MS = 600;         // prevent rapid re-triggers
const MAX_DURATION = 220;         // if loud > this many ms → probably not a sharp tap (voice/clap)
const CALIB_MS = 2200;

let prevAvg = 0;                    // for onset detection
let loudStartTime = 0;              // track how long it's been loud

micBtn.addEventListener('click', async () => {
    if (isListening) return;

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micBtn.classList.add('listening');
        status.textContent = "Calibrating silence... stay quiet for ~2 seconds";

        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();

        analyser.fftSize = 256;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);

        // Calibrate noise floor
        let noiseSamples = [];
        const calibStart = Date.now();

        function calibrate() {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < DETECTION_BINS; i++) sum += dataArray[i] || 0;
            noiseSamples.push(sum / DETECTION_BINS);

            if (Date.now() - calibStart < CALIB_MS) {
                requestAnimationFrame(calibrate);
            } else {
                const noiseFloor = noiseSamples.reduce((a, b) => a + b, 0) / noiseSamples.length;
                THRESHOLD_BASE = Math.max(THRESHOLD_BASE, noiseFloor + 38); // adaptive + good margin

                status.textContent = `Listening for taps... (sens: ${THRESHOLD_BASE.toFixed(0)})`;
                console.log(`Noise floor ≈ ${noiseFloor.toFixed(1)} → threshold ${THRESHOLD_BASE.toFixed(1)}`);

                prevAvg = noiseFloor; // start from calm level
                drawVisualizer();
                detectTap();
            }
        }

        calibrate();

    } catch (err) {
        status.textContent = "Microphone access denied 😕";
        console.error(err);
    }
});

function drawVisualizer() {
    if (!analyser) return;
    requestAnimationFrame(drawVisualizer);

    analyser.getByteFrequencyData(dataArray);
    const step = Math.floor(dataArray.length / bars.length);

    bars.forEach((bar, i) => {
        const val = dataArray[i * step] || 0;
        bar.style.height = Math.max(4, (val / 256) * 100) + 'px';
    });
}

function detectTap() {
    if (!analyser) return;

    analyser.getByteFrequencyData(dataArray);

    // Average over detection bins
    let sum = 0;
    for (let i = 0; i < DETECTION_BINS; i++) {
        sum += dataArray[i] || 0;
    }
    const currentAvg = sum / DETECTION_BINS;

    const now = Date.now();

    // 1. Sudden onset (jump from previous frame)
    const onsetStrength = currentAvg - prevAvg;

    // 2. Track duration of loud event
    if (currentAvg > THRESHOLD_BASE) {
        if (loudStartTime === 0) {
            loudStartTime = now;
        }

        const duration = now - loudStartTime;

        // Trigger only if: strong onset + loud enough + not too long (sharp tap)
        if (
            onsetStrength > ONSET_MARGIN &&
            currentAvg > THRESHOLD_BASE &&
            duration < MAX_DURATION &&
            now - lastTrigger > COOLDOWN_MS
        ) {
            sound.currentTime = 0;
            sound.play().catch(e => console.log("Play failed", e));

            micBtn.classList.add('hit');
            status.textContent = "TAP DETECTED! 👊";

            setTimeout(() => {
                micBtn.classList.remove('hit');
                status.textContent = "Listening for taps...";
                loudStartTime = 0; // reset
            }, 700);

            lastTrigger = now;
            loudStartTime = 0; // reset after trigger
        }
    } else {
        // Went quiet again → reset timer
        loudStartTime = 0;
    }

    prevAvg = currentAvg * 0.7 + prevAvg * 0.3; // smooth a bit (EMA)

    requestAnimationFrame(detectTap);
}