/**
 * script.js — Vela single-page app
 * Feed + player modal + mini-player. One persistent <audio> powers both.
 *
 * What's new in this version
 *  - Player modal opens instantly from the data already on the card; audio
 *    starts buffering in parallel while info/suggestions load (with loaders).
 *  - Skeleton loaders for the feed (progressive) and the player.
 *  - Smooth seek bar: rAF-driven, buffered range, scrub preview, seek on release.
 *  - Searching from the player hides the modal and shows results on the main feed.
 *  - Sound Settings (EQ + effects) live in a collapsed container.
 */
(function () {
    'use strict';

    /* ============================================================
     * API + formatters + constants
     * ============================================================ */
    const API = {
        search:      (q, limit = 5)   => fetch(`/search?q=${encodeURIComponent(q)}&limit=${limit}`).then(r => r.json()),
        info:        (id)             => fetch(`/info?id=${encodeURIComponent(id)}`).then(r => r.json()),
        suggestions: (id, limit = 10) => fetch(`/suggestions?id=${encodeURIComponent(id)}&limit=${limit}`).then(r => r.json()),
        audioUrl:    (id)             => `/audio?id=${encodeURIComponent(id)}`,
    };
    const CATEGORY_EMOJI = {
        Design: '🏠', Science: '🌀', Music: '🎧', Tech: '📱',
        Food: '🍜', Gaming: '🎮', Learn: '📈', Travel: '🥾', All: '📺',
    };
    const CATEGORY_COLORS = {
        Design: ['#ff375f', '#ff9f0a'], Science: ['#64d2ff', '#5e5ce6'],
        Music: ['#bf5af2', '#ff375f'], Tech: ['#0a84ff', '#5e5ce6'],
        Food:  ['#ff9f0a', '#ff453a'], Gaming: ['#30d158', '#64d2ff'],
        Learn: ['#ffd60a', '#ff9f0a'], Travel: ['#5e5ce6', '#0a84ff'],
        All:   ['#5e5ce6', '#0a84ff'],
    };
    const BROWSE_QUERIES = [
        { cat: 'Design',  q: 'minimal design tutorial' },
        { cat: 'Science', q: 'science explained' },
        { cat: 'Music',   q: 'lo-fi music' },
        { cat: 'Tech',    q: 'tech review' },
        { cat: 'Food',    q: 'street food recipe' },
        { cat: 'Gaming',  q: 'indie game devlog' },
        { cat: 'Learn',   q: 'learn something new' },
        { cat: 'Travel',  q: 'travel vlog' },
    ];

    const byId = id => document.getElementById(id);
    const NBSP = '\u00a0';

    const fmtViews = n => {
        if (!n) return '';
        if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + 'M';
        if (n >= 1e3) return Math.round(n / 1e3) + 'K';
        return String(n);
    };
    const fmtDuration = sec => {
        if (!sec || !isFinite(sec)) return '--:--';
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = Math.floor(sec % 60);
        return h > 0
            ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
            : `${m}:${String(s).padStart(2, '0')}`;
    };
    const fmtAge = d => {
        if (d == null) return '';
        if (d < 1) return 'Today';
        if (d === 1) return 'Yesterday';
        if (d < 7) return d + ' days ago';
        if (d < 30) return Math.floor(d / 7) + ' weeks ago';
        if (d < 365) return Math.floor(d / 30) + ' months ago';
        return '1 year ago';
    };
    const escapeHtml = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fillRange = r => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
    const tm = s => isFinite(s)
        ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
        : '0:00';

    // Row layout: [title, channel, cat, views, days, durLabel, emoji, desc, id, thumb, durSeconds]
    function toRow(v, cat) {
        cat = cat || v._cat || 'All';
        return [
            v.title || 'Untitled', v.channel || v.uploader || 'YouTube',
            cat, v.views || 0, v._days || 0, fmtDuration(v.duration),
            CATEGORY_EMOJI[cat] || '📺', v.description || '', v.id, v.thumbnail || '',
            v.duration || 0,
        ];
    }
    function rowToPreview(r) {
        return { id: r[8], title: r[0], uploader: r[1], thumbnail: r[9], description: r[7], duration: r[10] };
    }
    function suggestionToPreview(v) {
        return { id: v.id, title: v.title, uploader: v.channel || v.uploader, thumbnail: v.thumbnail, description: '', duration: v.duration };
    }

    function guessCategory(title) {
        const t = (title || '').toLowerCase();
        if (/music|song|beat|audio|piano|guitar/.test(t)) return 'Music';
        if (/code|dev|programming|tech|software|app/.test(t)) return 'Tech';
        if (/science|physics|chemistry|space/.test(t)) return 'Science';
        if (/food|cook|recipe|eat/.test(t)) return 'Food';
        if (/game|play|gaming/.test(t)) return 'Gaming';
        if (/travel|trip|tour|vlog/.test(t)) return 'Travel';
        if (/design|art|make|build/.test(t)) return 'Design';
        if (/learn|study|math|course/.test(t)) return 'Learn';
        return 'All';
    }

    /* ============================================================
     * PLAYER STATE
     * ============================================================ */
    const player = {
        audio: null,
        video: null,
        suggestions: [],
        sugLoading: false,
        infoLoading: false,
        like: 0, dis: 0, follow: 0, save: 0,
        modalOpen: false,
        busy: false,
        req: 0,                 // increments per openPlayer -> drops stale responses
        seeking: false, seekT: 0,
        colors: CATEGORY_COLORS.Music,
        G: null,                // Web Audio graph
        graphPending: null,
    };
    const app = { runSearch: null };   // filled in by initIndexPage
    const el = {};                     // cached DOM refs

    const eqv = [0, 0, 0, 0, 0];
    const fxv = { rv: 0, dl: 0, dt: 300, ch: 0 };
    const EQ_FREQ = [60, 230, 910, 3600, 14000];
    const EQ_LAB  = ['60', '230', '910', '3.6k', '14k'];
    const PRESETS = {
        Flat: [0, 0, 0, 0, 0], 'Bass boost': [8, 5, 0, -1, -1],
        Vocal: [-2, 1, 4, 3, 0], Treble: [-2, -1, 0, 4, 7],
    };

    let toastTimer;
    function toast(msg) {
        const t = byId('toast');
        t.textContent = msg;
        t.classList.add('on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('on'), 1800);
    }

    function setCssColors(cat) {
        const c = CATEGORY_COLORS[cat] || CATEGORY_COLORS.All;
        document.documentElement.style.setProperty('--c1', c[0]);
        document.documentElement.style.setProperty('--c2', c[1]);
        player.colors = c;
        return c;
    }

    /* ----- modal open / close ----- */
    function showModal() {
        byId('playerModal').classList.add('on');
        document.body.classList.add('modal-open');
        player.modalOpen = true;
        hideMiniBar();
    }
    function hideModal() {
        byId('playerModal').classList.remove('on');
        document.body.classList.remove('modal-open');
        player.modalOpen = false;
    }
    function closeModal() {
        hideModal();
        if (player.video) showMiniBar();
    }
    function showMiniBar() {
        if (!player.video) return;
        byId('miniPlayer').classList.add('on');
        document.body.classList.add('has-mini');
        syncMiniBarMeta();
    }
    function hideMiniBar() {
        byId('miniPlayer').classList.remove('on');
        document.body.classList.remove('has-mini');
    }

    /* ----- buffering / loading state ----- */
    function setBusy(on) {
        player.busy = on;
        byId('pp').classList.toggle('busy', on);
        byId('mpPlay').classList.toggle('busy', on);
        byId('art').classList.toggle('busy', on);
        const st = byId('status');
        st.textContent = on ? 'Loading audio…' : '';
        st.classList.toggle('on', on);
    }

    /* ----- duration / buffered helpers ----- */
    function getDur() {
        const a = player.audio;
        if (a && isFinite(a.duration) && a.duration > 0) return a.duration;
        return (player.video && player.video.duration) || 0;
    }
    function bufEnd(a) {
        const t = a.currentTime;
        for (let i = 0; i < a.buffered.length; i++) {
            if (a.buffered.start(i) <= t + 0.5 && a.buffered.end(i) >= t) return a.buffered.end(i);
        }
        return t;
    }

    /* ----- mini-bar metadata sync ----- */
    function syncMiniBarMeta() {
        const v = player.video;
        if (!v) return;
        const cat = guessCategory(v.title);
        const colors = CATEGORY_COLORS[cat] || CATEGORY_COLORS.All;

        byId('mpTitle').textContent = v.title || '—';
        byId('mpSub').textContent   = (v.uploader || 'YouTube') + (v.duration ? ' · ' + fmtDuration(v.duration) : '');

        const art = byId('mpArt');
        if (v.thumbnail) {
            art.style.backgroundImage =
                `url("${v.thumbnail}"), linear-gradient(145deg,${colors[0]},${colors[1]})`;
            art.textContent = '';
        } else {
            art.style.backgroundImage = '';
            art.textContent = CATEGORY_EMOJI[cat] || '🎧';
        }
    }

    /* ----- render video metadata (works with partial preview data) ----- */
    function renderMeta(v) {
        const hasTitle = !!v.title;
        byId('playerModal').classList.toggle('no-preview', !hasTitle);

        const cat = guessCategory(v.title);
        setCssColors(cat);

        const title = v.title || NBSP;
        const who = v.uploader || (hasTitle ? 'YouTube' : NBSP);
        byId('pTitle').textContent = title;
        byId('mt').textContent     = title;
        byId('ms').textContent     = who;
        byId('chn').textContent    = who;
        byId('chav').textContent   = hasTitle ? ((v.uploader || 'Y')[0] || 'Y').toUpperCase() : NBSP;
        document.title = hasTitle ? v.title + ' – Vela' : 'Now playing – Vela';

        const art = byId('art');
        if (v.thumbnail) {
            art.style.backgroundImage = `url("${v.thumbnail}")`;
            art.style.backgroundSize = 'cover';
            art.style.backgroundPosition = 'center';
            art.textContent = '';
        } else {
            art.style.backgroundImage = '';
            art.textContent = hasTitle ? (CATEGORY_EMOJI[cat] || '🎧') : '';
        }

        byId('meta').textContent = hasTitle
            ? who + (v.duration ? ' · ' + fmtDuration(v.duration) : '')
            : NBSP;
        byId('desc').classList.toggle('loading', player.infoLoading);
        byId('dtxt').textContent = v.description || (player.infoLoading ? '' : 'No description available.');

        syncMiniBarMeta();
        syncMediaSession(v);
    }
    function resetActions() {
        player.like = player.dis = player.follow = player.save = 0;
        byId('like').setAttribute('aria-pressed', 'false');
        byId('dislike').setAttribute('aria-pressed', 'false');
        byId('follow').setAttribute('aria-pressed', 'false');
        byId('follow').textContent = 'Follow';
        byId('save').setAttribute('aria-pressed', 'false');
        updateLikes();
    }
    function updateLikes() {
        byId('lc').textContent = fmtViews(48200 + player.like);
    }

    function syncMediaSession(v) {
        if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: v.title || '', artist: v.uploader || '',
                artwork: v.thumbnail ? [{ src: v.thumbnail, sizes: '480x360' }] : [],
            });
        } catch (e) {}
    }

    /* ----- suggestions ----- */
    function renderSuggestions() {
        const box = byId('list');
        if (player.sugLoading) {
            box.innerHTML = Array.from({ length: 5 }, () =>
                `<div class="sg sk" aria-hidden="true"><span class="th shim"></span>
                    <span class="sk-lines"><i class="shim"></i><i class="shim w60"></i></span></div>`).join('');
            return;
        }
        box.innerHTML = player.suggestions.length
            ? player.suggestions.map(v => {
                const c = CATEGORY_COLORS[v._cat || 'All'] || CATEGORY_COLORS.All;
                return `<button class="sg" data-id="${escapeHtml(v.id)}">
                    <span class="th" style="--a:${c[0]};--b:${c[1]}">
                        ${v.thumbnail ? `<img src="${escapeHtml(v.thumbnail)}" alt="" loading="lazy">` : ''}
                        <i>${fmtDuration(v.duration)}</i>
                    </span>
                    <span>
                        <h4>${escapeHtml(v.title)}</h4>
                        <small>${escapeHtml(v.channel || 'YouTube')}<br>YouTube</small>
                    </span>
                </button>`;
            }).join('')
            : '<p style="color:var(--tx2)">No suggestions yet.</p>';
    }

    /* ----- open player: modal first, data second ----- */
    function openPlayer(id, preview) {
        // Same track already loaded -> just reveal it.
        if (player.video && player.video.id === id) {
            showModal();
            return;
        }
        const req = ++player.req;
        const v = Object.assign({ id }, preview || {});
        player.video = v;
        player.infoLoading = true;
        player.sugLoading = true;
        player.suggestions = [];

        // 1) Show the modal immediately with whatever we already know.
        showModal();
        byId('playerModal').scrollTop = 0;
        resetActions();
        renderMeta(v);
        renderSuggestions();

        // 2) Start streaming audio right away (user gesture -> autoplay allowed).
        const a = player.audio;
        setBusy(true);
        a.src = API.audioUrl(id);
        a.load();
        a.play().catch(() => {});

        // 3) Fetch details + suggestions in parallel.
        API.info(id)
            .then(data => {
                if (req !== player.req) return;
                player.infoLoading = false;
                player.video = Object.assign(v, data);
                renderMeta(player.video);
            })
            .catch(err => {
                if (req !== player.req) return;
                console.warn('Info failed', err);
                player.infoLoading = false;
                renderMeta(player.video);
                toast('Could not load video details');
            });

        API.suggestions(id, 10)
            .then(s => {
                if (req !== player.req) return;
                player.suggestions = (s.suggestions || []).map(x => ({ ...x, _cat: guessCategory(x.title) }));
            })
            .catch(err => console.warn('Suggestions failed', err))
            .finally(() => {
                if (req !== player.req) return;
                player.sugLoading = false;
                renderSuggestions();
            });

        try { history.replaceState({ ref: id }, '', `/?ref=${encodeURIComponent(id)}`); } catch (e) {}
    }

    /* ----- Web Audio graph (lazy, on first EQ/effects use) ----- */
    async function initAudioGraph() {
        if (player.G) return true;
        if (player.graphPending) return player.graphPending;

        player.graphPending = (async () => {
            if (typeof Tone === 'undefined') {
                toast("Audio effects library didn't load");
                return false;
            }
            try {
                await Tone.start();
                const c = Tone.getContext().rawContext;
                const src = c.createMediaElementSource(player.audio);

                const bands = EQ_FREQ.map((f, i) => {
                    const b = c.createBiquadFilter();
                    b.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking';
                    b.frequency.value = f;
                    b.Q.value = 1;
                    return b;
                });
                src.connect(bands[0]);
                for (let i = 0; i < 4; i++) bands[i].connect(bands[i + 1]);

                const chorus = new Tone.Chorus({ frequency: 1.5, delayTime: 3.5, depth: .7, wet: 0 }).start();
                const delay  = new Tone.FeedbackDelay({ delayTime: .3, feedback: .35, wet: 0 });
                const reverb = new Tone.Reverb({ decay: 3.2, wet: 0 });
                const an     = new Tone.Analyser('fft', 64);

                Tone.connect(bands[4], chorus);
                chorus.chain(delay, reverb, an, Tone.getDestination());
                await reverb.ready;

                player.G = { bands, chorus, delay, reverb, an };
                applyAudioGraph();
                return true;
            } catch (e) {
                console.error('Audio graph init failed', e);
                player.graphPending = null;
                toast("Audio effects couldn't start");
                return false;
            }
        })();

        return player.graphPending;
    }
    function applyAudioGraph() {
        if (!player.G) return;
        eqv.forEach((v, i) => player.G.bands[i].gain.value = v);
        player.G.reverb.wet.value      = fxv.rv / 100;
        player.G.delay.wet.value       = fxv.dl / 100;
        player.G.delay.delayTime.value = fxv.dt / 1000;
        player.G.chorus.wet.value      = fxv.ch / 100;
    }

    /* ============================================================
     * INIT
     * ============================================================ */
    document.addEventListener('DOMContentLoaded', () => {
        player.audio = byId('globalAudio');
        player.audio.volume = 1.0;
        ['seek', 'cur', 'dur', 'mpProgress', 'art', 'viz'].forEach(id => el[id] = byId(id));
        el.g = el.viz.getContext('2d');

        setupPlayerUI();
        setupMiniBarUI();
        setupGlobalHandlers();
        initIndexPage();
        requestAnimationFrame(frame);

        const ref = new URLSearchParams(location.search).get('ref');
        if (ref) openPlayer(ref);
    });

    /* ----- single animation loop: seek bar, mini progress, visualizer ----- */
    let lastCur = '', lastDur = '';
    function frame() {
        requestAnimationFrame(frame);
        const a = player.audio;
        if (!a) return;
        const mini = document.body.classList.contains('has-mini');
        if (!player.modalOpen && !mini) return;

        const dur = getDur();
        const t = player.seeking ? player.seekT : a.currentTime;
        const frac = player.seeking
            ? el.seek.value / 1000
            : (dur ? Math.min(1, t / dur) : 0);

        if (mini) el.mpProgress.style.transform = 'scaleX(' + frac + ')';
        if (!player.modalOpen) return;

        if (!player.seeking) el.seek.value = frac * 1000;
        el.seek.style.setProperty('--p', (frac * 100) + '%');
        el.seek.style.setProperty('--b', (dur ? Math.min(100, bufEnd(a) / dur * 100) : 0) + '%');

        const cs = tm(t), ds = dur ? tm(dur) : '--:--';
        if (cs !== lastCur) { el.cur.textContent = cs; lastCur = cs; }
        if (ds !== lastDur) { el.dur.textContent = ds; lastDur = ds; }

        drawViz(a);
    }

    function drawViz(a) {
        const cv = el.viz, g = el.g;
        const w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return;
        const d = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(w * d)) {
            cv.width = Math.round(w * d);
            cv.height = Math.round(h * d);
        }
        g.setTransform(d, 0, 0, d, 0, 0);
        g.clearRect(0, 0, w, h);
        const n = 32, gap = 4, bw = (w - gap * (n - 1)) / n;
        const gr = g.createLinearGradient(0, h, 0, 0);
        gr.addColorStop(0, player.colors[1]);
        gr.addColorStop(1, player.colors[0]);
        g.fillStyle = gr;
        const playing = !a.paused && !player.busy;
        const vals = player.G && playing ? player.G.an.getValue() : null;
        let bass = 0;
        for (let i = 0; i < n; i++) {
            const v = vals
                ? Math.max(0, Math.min(1, (vals[i] + 95) / 70))
                : (playing ? 0.08 + 0.04 * Math.sin(Date.now() / 400 + i) : 0.03);
            const bh = Math.max(5, v * h);
            g.beginPath();
            if (g.roundRect) g.roundRect(i * (bw + gap), h - bh, bw, bh, bw / 2);
            else g.rect(i * (bw + gap), h - bh, bw, bh);
            g.fill();
            if (i < 3) bass += v / 3;
        }
        el.art.style.transform = 'scale(' + (1 + bass * .04) + ')';
    }

    /* ----- player modal events ----- */
    function setupPlayerUI() {
        const $ = byId;
        const aud = player.audio;

        $('playerBack').onclick = closeModal;
        $('playerAcct').onclick = () => toast("Sign-in isn't connected yet");

        // Search from the player: close modal, show results on the main screen.
        const pq = $('pq');
        pq.addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const q = pq.value.trim();
            if (!q) return;
            pq.value = '';
            pq.blur();
            closeModal();
            if (app.runSearch) app.runSearch(q);
        });

        // Transport
        $('pp').onclick = () => {
            if (aud.paused) {
                aud.play().catch(err => {
                    console.warn('play() rejected', err);
                    toast("Couldn't play the audio");
                });
            } else aud.pause();
        };
        $('back10').onclick = () => aud.currentTime = Math.max(0, aud.currentTime - 10);
        $('fwd10').onclick  = () => aud.currentTime = Math.min(getDur() || 1e9, aud.currentTime + 10);
        $('loopa').onclick  = e => {
            aud.loop = !aud.loop;
            e.currentTarget.setAttribute('aria-pressed', aud.loop);
        };
        $('mute').onclick   = e => {
            aud.muted = !aud.muted;
            e.currentTarget.setAttribute('aria-pressed', aud.muted);
        };

        // Seek: preview while dragging, commit on release (no stutter).
        const seek = $('seek'), vol = $('vol');
        seek.addEventListener('input', () => {
            player.seeking = true;
            player.seekT = seek.value / 1000 * getDur();
        });
        seek.addEventListener('change', () => {
            const d = getDur();
            if (d) aud.currentTime = seek.value / 1000 * d;
            player.seeking = false;
        });
        seek.addEventListener('blur', () => { player.seeking = false; });
        vol.oninput = () => { aud.volume = vol.value / 100; fillRange(vol); };

        // Actions
        $('like').onclick = () => {
            player.like ^= 1; player.dis = 0;
            $('like').setAttribute('aria-pressed', !!player.like);
            $('dislike').setAttribute('aria-pressed', 'false');
            updateLikes();
        };
        $('dislike').onclick = () => {
            player.dis ^= 1;
            if (player.dis) {
                player.like = 0;
                $('like').setAttribute('aria-pressed', 'false');
                updateLikes();
            }
            $('dislike').setAttribute('aria-pressed', !!player.dis);
        };
        $('follow').onclick = e => {
            player.follow ^= 1;
            e.currentTarget.setAttribute('aria-pressed', !!player.follow);
            e.currentTarget.textContent = player.follow ? 'Following' : 'Follow';
        };
        $('save').onclick = e => {
            player.save ^= 1;
            e.currentTarget.setAttribute('aria-pressed', !!player.save);
            toast(player.save ? 'Saved' : 'Removed from Saved');
        };
        $('share').onclick = async () => {
            try {
                if (navigator.share) await navigator.share({ title: (player.video && player.video.title) || 'Vela', url: location.href });
                else { await navigator.clipboard.writeText(location.href); toast('Link copied'); }
            } catch (e) {}
        };
        $('dl').onclick = () => {
            if (!player.video) return;
            const a = document.createElement('a');
            a.href = API.audioUrl(player.video.id);
            a.download = (player.video.title || 'audio') + '.m4a';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast('Download started');
        };

        // Description toggle
        const dsc = $('desc');
        const tg = () => {
            if (dsc.classList.contains('loading')) return;
            const open = dsc.classList.toggle('open');
            dsc.setAttribute('aria-expanded', open);
            $('more').textContent = open ? 'Show less' : '…more';
        };
        dsc.onclick = tg;
        dsc.onkeydown = e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tg(); }
        };

        // Suggestions: open instantly with the data we already have.
        $('list').onclick = e => {
            const b = e.target.closest('.sg[data-id]');
            if (!b) return;
            const s = player.suggestions.find(x => x.id === b.dataset.id);
            openPlayer(b.dataset.id, s ? suggestionToPreview(s) : undefined);
        };

        // Sound Settings (collapsed by default)
        $('settingsToggle').onclick = () => {
            const open = $('settings').classList.toggle('open');
            $('settingsToggle').setAttribute('aria-expanded', open);
        };

        // EQ / FX UI
        $('eq').innerHTML = EQ_LAB.map((l, i) =>
            `<label><output>0</output><input type="range" min="-12" max="12" step=".5" value="0" data-b="${i}" aria-label="${l} Hz"><span>${l}</span></label>`
        ).join('');
        $('pre').innerHTML = Object.keys(PRESETS).map(k =>
            `<button class="chip" data-p="${k}">${k}</button>`
        ).join('');

        const showEq = () => [...document.querySelectorAll('#eq input')].forEach((r, i) => {
            r.value = eqv[i];
            r.previousElementSibling.textContent = (eqv[i] > 0 ? '+' : '') + eqv[i];
        });

        $('eq').oninput = e => {
            const r = e.target;
            eqv[+r.dataset.b] = +r.value;
            r.previousElementSibling.textContent = (r.value > 0 ? '+' : '') + r.value;
            initAudioGraph().then(ok => { if (ok) applyAudioGraph(); });
        };
        $('pre').onclick = e => {
            const b = e.target.closest('[data-p]');
            if (!b) return;
            PRESETS[b.dataset.p].forEach((v, i) => eqv[i] = v);
            showEq();
            initAudioGraph().then(ok => {
                if (ok) { applyAudioGraph(); toast(b.dataset.p); }
            });
        };

        const FXT = { rv: v => v + '%', dl: v => v + '%', ch: v => v + '%', dt: v => v + ' ms' };
        const showFx = () => [...document.querySelectorAll('[data-fx]')].forEach(r => {
            r.value = fxv[r.dataset.fx];
            r.nextElementSibling.textContent = FXT[r.dataset.fx](r.value);
            fillRange(r);
        });
        [...document.querySelectorAll('[data-fx]')].forEach(r => {
            r.oninput = () => {
                fxv[r.dataset.fx] = +r.value;
                r.nextElementSibling.textContent = FXT[r.dataset.fx](r.value);
                fillRange(r);
                initAudioGraph().then(ok => { if (ok) applyAudioGraph(); });
            };
        });
        $('fxreset').onclick = () => {
            Object.assign(fxv, { rv: 0, dl: 0, dt: 300, ch: 0 });
            showFx();
            if (player.G) applyAudioGraph();
        };

        // Audio element events -> modal + mini-bar
        const syncPlay = () => {
            const playing = !aud.paused;
            $('pp').setAttribute('aria-pressed', playing);
            $('pp').setAttribute('aria-label', playing ? 'Pause' : 'Play');
            $('mpPlay').setAttribute('aria-pressed', playing);
        };
        aud.addEventListener('play', syncPlay);
        aud.addEventListener('pause', syncPlay);
        aud.addEventListener('loadstart', () => { if (aud.getAttribute('src')) setBusy(true); });
        aud.addEventListener('waiting', () => setBusy(true));
        aud.addEventListener('canplay', () => setBusy(false));
        aud.addEventListener('playing', () => setBusy(false));
        aud.addEventListener('error', () => {
            if (!aud.getAttribute('src')) return;           // src was cleared on purpose
            setBusy(false);
            console.warn('audio error', aud.error);
            toast(aud.error && aud.error.code === 4 ? 'Audio not supported' : "Couldn't load the audio");
        });
        aud.addEventListener('ended', () => {
            if (!player.modalOpen && !aud.loop) hideMiniBar();
        });

        // Lock-screen / headset controls
        if ('mediaSession' in navigator) {
            const set = (n, fn) => { try { navigator.mediaSession.setActionHandler(n, fn); } catch (e) {} };
            set('play', () => aud.play().catch(() => {}));
            set('pause', () => aud.pause());
            set('seekbackward', () => aud.currentTime = Math.max(0, aud.currentTime - 10));
            set('seekforward', () => aud.currentTime = Math.min(getDur() || 1e9, aud.currentTime + 10));
        }

        [...document.querySelectorAll('input[type=range]')].forEach(fillRange);
        showFx();
        showEq();
    }

    /* ----- mini-bar events ----- */
    function setupMiniBarUI() {
        const mp = byId('miniPlayer');

        mp.addEventListener('click', e => {
            if (e.target.closest('button')) return;
            if (player.video) showModal();
        });

        byId('mpPlay').onclick = e => {
            e.stopPropagation();
            if (player.audio.paused) player.audio.play().catch(() => toast("Couldn't play the audio"));
            else player.audio.pause();
        };

        byId('mpClose').onclick = e => {
            e.stopPropagation();
            const a = player.audio;
            a.pause();
            a.removeAttribute('src');
            a.load();
            player.req++;               // drop any in-flight info/suggestions
            player.video = null;
            setBusy(false);
            hideMiniBar();
        };
    }

    function setupGlobalHandlers() {
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && player.modalOpen) closeModal();
        });
        // Fade images in once loaded; hide broken ones.
        document.addEventListener('load', e => {
            if (e.target.tagName === 'IMG') e.target.classList.add('ld');
        }, true);
        document.addEventListener('error', e => {
            if (e.target.tagName === 'IMG') e.target.style.display = 'none';
        }, true);
    }

    /* ============================================================
     * FEED
     * ============================================================ */
    function initIndexPage() {
        const $  = s => document.querySelector(s);
        const feed = $('#feed'), qInput = $('#q'), sb = $('#sb'), clearBtn = $('#clear');
        const sortSel = $('#sort'), titleEl = $('#title'), countEl = $('#count');
        const seg = $('#seg'), nav = $('#nav'), scrim = $('#scrim'),
              drawer = $('#drawer'), sheet = $('#sheet'),
              sheetBody = $('#sheetbody');

        const state = {
            q: '', tab: 'home', view: 'grid', sort: 'rec',
            saved: new Set(), videos: [], baseVideos: [],
            loading: false, browsing: false, token: 0, seen: new Set(),
        };
        try {
            const s = JSON.parse(localStorage.getItem('vela') || '{}');
            if (s.view) state.view = s.view;
            if (Array.isArray(s.saved)) state.saved = new Set(s.saved);
        } catch (e) {}
        const persist = () => {
            try {
                localStorage.setItem('vela', JSON.stringify({
                    view: state.view, saved: [...state.saved],
                }));
            } catch (e) {}
        };

        function setView(v) {
            state.view = v;
            seg.classList.toggle('list', v === 'list');
            seg.querySelectorAll('button').forEach(b =>
                b.setAttribute('aria-pressed', b.dataset.v === v));
            persist();
            render();
        }
        function setTab(t) {
            state.tab = t;
            document.querySelectorAll('nav button').forEach(x =>
                x.dataset.t === t ? x.setAttribute('aria-current', 'page')
                                  : x.removeAttribute('aria-current'));
            render();
        }

        const TITLES = { home: 'For you', explore: 'Trending', subs: 'Following', saved: 'Saved' };

        const skeletons = n => Array.from({ length: n }, (_, i) =>
            `<article class="card sk" aria-hidden="true" style="animation-delay:${i * 50}ms">
                <div class="thumb shim"></div>
                <div class="meta"><div class="ch shim"></div>
                    <div class="sk-lines"><i class="shim"></i><i class="shim w60"></i></div></div>
            </article>`).join('');

        function render() {
            const q = state.q.trim();
            let list = state.videos.slice();

            if (state.tab === 'saved') list = list.filter(r => state.saved.has(r[8]));
            const so = state.tab === 'explore' ? 'views' : state.sort;
            if (so === 'views') list.sort((a, b) => b[3] - a[3]);
            else if (so === 'new') list.sort((a, b) => a[4] - b[4]);

            titleEl.textContent = q ? 'Results' : TITLES[state.tab];
            countEl.textContent = state.loading
                ? 'Loading…'
                : list.length + (list.length === 1 ? ' video' : ' videos') +
                  (q ? ` for "${q}"` : '');

            feed.className = state.view === 'list' ? 'list' : '';
            feed.setAttribute('aria-busy', state.loading);

            if (!list.length && !state.loading) {
                feed.innerHTML = `<div class="empty">
                        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                        <h2>${state.tab === 'saved' ? 'Nothing saved yet' : 'No videos found'}</h2>
                        <div>${state.tab === 'saved'
                            ? 'Tap the bookmark on any video to keep it here.'
                            : 'Try a different word or search for something else.'}</div>
                    </div>`;
                return;
            }

            const cards = list.map((row, n) => {
                const [title, channel, cat, views, days, dur, emoji, desc, id, thumb] = row;
                const colors = CATEGORY_COLORS[cat] || CATEGORY_COLORS.All;
                const cs = `--c1:${colors[0]};--c2:${colors[1]}`;
                const isSaved = state.saved.has(id);
                const fresh = !state.seen.has(id);
                state.seen.add(id);
                const subline = views
                    ? `${fmtViews(views)} views${days ? ' · ' + fmtAge(days) : ''}`
                    : 'YouTube';
                return `<article class="card${fresh ? '' : ' na'}" data-id="${escapeHtml(id)}" style="animation-delay:${Math.min(n, 8) * 40}ms">
                    <div class="thumb" style="${cs}">
                        ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy">` : ''}
                        <span class="g" aria-hidden="true" style="${thumb ? 'display:none' : ''}">${emoji}</span>
                        <span class="dur">${dur}</span>
                        <button class="save" data-id="${escapeHtml(id)}" aria-pressed="${isSaved}" aria-label="Save video">
                            <svg viewBox="0 0 24 24"><path d="M6 4h12v17l-6-4-6 4z"/></svg>
                        </button>
                    </div>
                    <div class="meta">
                        <div class="ch" style="${cs}" aria-hidden="true">${escapeHtml((channel[0] || '?').toUpperCase())}</div>
                        <div>
                            <h3 class="t">${escapeHtml(title)}</h3>
                            <div class="s">${escapeHtml(channel)}<br><span class="v">${subline}</span></div>
                            <p class="d">${escapeHtml(desc)}</p>
                        </div>
                    </div>
                </article>`;
            }).join('');

            feed.innerHTML = cards + (state.loading ? skeletons(list.length ? 3 : 8) : '');
        }

        /* ----- browse feed: renders progressively as each category arrives ----- */
        async function loadBrowseFeed() {
            state.browsing = true;
            state.loading = true;
            state.seen = new Set();
            state.videos = [];
            render();

            const chunks = new Array(BROWSE_QUERIES.length).fill(null);
            const rebuild = () => {
                const seen = new Set();
                state.baseVideos = chunks.filter(Boolean).flat()
                    .filter(r => r[8] && !seen.has(r[8]) && seen.add(r[8]));
                if (!state.q.trim()) {           // don't clobber an active search
                    state.videos = state.baseVideos.slice();
                    render();
                }
            };

            await Promise.all(BROWSE_QUERIES.map((b, i) =>
                API.search(b.q, 3)
                    .then(d => { chunks[i] = (d.results || []).map(r => toRow(r, b.cat)); })
                    .catch(() => { chunks[i] = []; })
                    .then(rebuild)
            ));

            state.browsing = false;
            if (!state.q.trim()) { state.loading = false; render(); }
            if (!state.baseVideos.length) toast('Could not load videos');
        }

        /* ----- search ----- */
        let searchTimer, lastQuery = '';
        function doSearch(q, immediate) {
            clearTimeout(searchTimer);
            const run = async () => {
                if (!q) {                          // back to the browse feed
                    lastQuery = '';
                    state.token++;
                    state.videos = state.baseVideos.slice();
                    state.loading = state.browsing;
                    state.seen = new Set();
                    render();
                    return;
                }
                if (q === lastQuery && !state.loading) return;
                lastQuery = q;
                const tok = ++state.token;
                state.loading = true;
                state.videos = [];
                state.seen = new Set();
                render();
                try {
                    const data = await API.search(q, 20);
                    if (tok !== state.token) return;
                    state.videos = (data.results || []).map(v => toRow(v, 'All'));
                } catch (e) {
                    if (tok !== state.token) return;
                    console.error('Search failed', e);
                    toast('Search failed');
                } finally {
                    if (tok === state.token) { state.loading = false; render(); }
                }
            };
            if (immediate) run(); else searchTimer = setTimeout(run, 350);
        }

        // Called by the player's search box.
        app.runSearch = q => {
            q = (q || '').trim();
            qInput.value = q;
            state.q = q;
            sb.classList.toggle('has', !!q);
            if (state.tab !== 'home') setTab('home');
            doSearch(q, true);
            window.scrollTo({ top: 0 });
        };

        seg.onclick = e => {
            const b = e.target.closest('button');
            if (b) setView(b.dataset.v);
        };
        nav.onclick = e => {
            const b = e.target.closest('button');
            if (!b) return;
            setTab(b.dataset.t);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        qInput.oninput = e => {
            state.q = e.target.value;
            sb.classList.toggle('has', !!state.q);
            doSearch(state.q.trim());
        };
        qInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); qInput.blur(); doSearch(state.q.trim(), true); }
        });
        clearBtn.onclick = () => {
            qInput.value = ''; state.q = '';
            sb.classList.remove('has');
            qInput.focus();
            doSearch('', true);
        };
        sortSel.onchange = e => { state.sort = e.target.value; render(); };

        // Feed clicks: save button OR open player (instantly, with card data)
        feed.addEventListener('click', e => {
            const saveBtn = e.target.closest('.save');
            if (saveBtn) {
                e.stopPropagation();
                const id = saveBtn.dataset.id;
                if (state.saved.has(id)) { state.saved.delete(id); toast('Removed from Saved'); }
                else                     { state.saved.add(id);    toast('Saved'); }
                persist();
                saveBtn.setAttribute('aria-pressed', state.saved.has(id));
                if (state.tab === 'saved') render();
                return;
            }
            const card = e.target.closest('.card[data-id]');
            if (!card) return;
            const row = state.videos.find(r => r[8] === card.dataset.id);
            openPlayer(card.dataset.id, row ? rowToPreview(row) : undefined);
        });

        document.addEventListener('keydown', e => {
            if (e.key === '/' && !player.modalOpen && document.activeElement !== qInput) {
                e.preventDefault();
                qInput.focus();
            }
        });

        // Drawer + sheets
        const INFO = {
            help: ['Help', '<p>Search by title or channel from the bar at the top.</p><p>Use the layout switch to move between grid and list, and tap the bookmark on a video to save it.</p>'],
            terms: ['Terms of Service', "<p>Placeholder text: replace this with your platform's Terms of Service before launch.</p>"],
            about: ['About', '<p>Vela is a place to browse videos without a player getting in the way: search, scan and save.</p>'],
            feedback: ['Send feedback', '<p>Tell us what to fix or add.</p><textarea id="fb" rows="4" placeholder="Your message"></textarea><button class="cta" id="send">Send feedback</button>'],
        };
        const closeAll = () => {
            drawer.classList.remove('on');
            sheet.classList.remove('on');
            scrim.classList.remove('on');
        };
        const openSheet = k => {
            const [t, h] = INFO[k];
            sheetBody.innerHTML = `<h2>${t}</h2>${h}`;
            drawer.classList.remove('on');
            sheet.classList.add('on');
            scrim.classList.add('on');
        };
        $('#menu').onclick = () => {
            drawer.classList.add('on');
            scrim.classList.add('on');
            drawer.querySelector('.item').focus();
        };
        scrim.onclick = closeAll;
        $('#dclose').onclick = closeAll;
        drawer.onclick = e => {
            const b = e.target.closest('[data-k]');
            if (b) openSheet(b.dataset.k);
        };
        sheet.onclick = e => {
            if (!e.target.closest('#send')) return;
            if (!$('#fb').value.trim()) { toast('Write a message first'); return; }
            closeAll();
            toast('Thanks for the feedback');
        };
        $('#acct').onclick = () => toast("Sign-in isn't connected yet");
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !player.modalOpen) closeAll();
        });

        setView(state.view);
        loadBrowseFeed();
    }
})();