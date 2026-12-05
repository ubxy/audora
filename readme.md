# Audora

### Listen freely. Sound better.

Audora is an open-source, self-hosted music streaming experience designed around uninterrupted playback, audio customization, and user control.

Built with Python, Flask, and yt-dlp, Audora brings together music discovery, on-demand playback, audio equalization, sound effects, and download capabilities in a unified interface.

No advertisements. No unnecessary distractions. Just music, the way you want to experience it.

---

## Screenshots

\<p align="center">
&#x20; \<img src="screenshots/screen1.png" alt="Audora - Main Interface" width="100%">
&#x20; \<br>
&#x20; \<em>Audora — Main Interface\</em>
\</p>

\<p align="center">
&#x20; \<img src="screenshots/screen2.png" alt="Audora - Music Player" width="100%">
&#x20; \<br>
&#x20; \<em>Audora — Music Experience\</em>
\</p>

---

## Features

- **Ad-Free Listening** — An uninterrupted music experience without injected advertisements.
- **Music Discovery & Playback** — Search, retrieve, and play music through yt-dlp.
- **Advanced Equalizer** — Fine-tune audio frequencies to suit different listening preferences.
- **Audio Effects** — Customize sound output with available audio enhancement effects.
- **Audio Downloads** — Download supported audio streams for offline playback.
- **Self-Hosted** — Run your own instance and maintain control over your listening environment.
- **Lightweight Architecture** — A Python-based backend with a minimal dependency footprint.

## Technology

| Component            | Technology     |
| -------------------- | -------------- |
| Application Backend  | Python / Flask |
| Media Extraction     | yt-dlp         |
| HTTP Client          | Requests       |
| Cross-Origin Support | Flask-CORS     |
| Templating           | Jinja2         |

## Installation

### Requirements

- Python 3.9+
- FFmpeg (recommended for media processing and audio conversion)
- pip

### Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/audora.git
cd audora
```

### Set up the environment

```bash
python -m venv venv
source venv/bin/activate
```

For Windows:

```bash
venv\Scripts\activate
```

### Install dependencies

```bash
pip install -r requirements.txt
```

### Launch Audora

```bash
python app.py
```

Access the application at:

[**http://127.0.0.1:5000**](http://127.0.0.1:5000)

---

## Configuration

Audora is designed to run as a self-hosted application. Review the application configuration before deployment, particularly:

- Host and port configuration.
- Download destination and storage permissions.
- FFmpeg availability.
- Network access and media source availability.

---

## Roadmap

Potential areas for future development:

- [ ] Persistent playlists and music libraries.
- [ ] Listening history and recently played tracks.
- [ ] Custom equalizer presets.
- [ ] Queue management and playback controls.
- [ ] Improved mobile and responsive experience.
- [ ] Background playback support.
- [ ] Additional audio customization options.

---

## Contributing

Audora is an open-source project, and contributions are welcome.

Whether it's improving the playback experience, introducing new audio capabilities, fixing bugs, or proposing architectural improvements, contributions are appreciated.

1. Fork the repository.
2. Create a feature branch.
3. Commit your changes.
4. Submit a Pull Request.

For significant changes, consider opening an issue first to discuss the proposed implementation.

---

## Disclaimer

Audora is an independent, community-driven project and is not affiliated with, endorsed by, or officially associated with YouTube or Google.

Audora uses yt-dlp for media extraction. Users are responsible for complying with applicable copyright laws, platform terms, and content licensing requirements. Download only content that you have the legal right or permission to download.

---

## License

Distributed under the license specified in the repository. See `LICENSE` for details.

---

\<p align="center">   \<strong>Audora\</strong>   \<br>   Listen freely. Sound better.   \<br>\<br>   \<sub>Built for those who believe music deserves a better listening experience.\</sub> \</p>
