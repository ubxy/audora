# Audora

### Listen freely. Sound better.

**Audora** is an open-source, self-hosted music streaming experience designed for listeners who want more control over how they discover, stream, and experience music.

Built around `yt-dlp` and Flask, Audora brings together ad-free playback, audio customization, sound effects, and media downloading in a unified interface. It aims to deliver a distraction-free listening experience without the overhead of conventional music streaming platforms.

<p align="center">
  <img src="screenshots/screen1.png" alt="Audora - Main Interface" width="100%">
</p>

## Overview

Most music platforms prioritize subscriptions, recommendations, and platform-specific ecosystems. Audora takes a different approach: a lightweight, self-hosted music player with an emphasis on listening freedom and audio customization.

Whether you want to stream your favourite tracks, fine-tune the sound profile, experiment with audio effects, or download audio for offline playback, Audora brings these capabilities together in one place.

## Features

- **Ad-Free Listening** — Enjoy music without advertising interruptions.
- **Music Streaming** — Stream audio through an extraction and playback pipeline powered by `yt-dlp`.
- **Audio Equalizer** — Fine-tune frequency levels to create a personalized listening profile.
- **Audio Effects** — Enhance playback with additional sound-processing capabilities.
- **Media Downloads** — Download supported audio content for offline listening.
- **Self-Hosted** — Run your own instance and retain control over your listening environment.
- **Lightweight Architecture** — A Python-based backend designed for straightforward deployment and maintenance.

## Screenshots

<p align="center">
  <img src="screenshots/screen1.png" alt="Audora Main Interface" width="100%">
  <br>
  <em>Audora — Main Interface</em>
</p>

<p align="center">
  <img src="screenshots/screen2.png" alt="Audora Music Player" width="100%">
  <br>
  <em>Audora — Music Player</em>
</p>

## Technology

| Component | Technology |
|---|---|
| Backend | Python, Flask |
| Media Extraction | yt-dlp |
| HTTP Client | Requests |
| Cross-Origin Support | Flask-CORS |
| Application Server | Werkzeug |

## Getting Started

### Prerequisites

- Python 3.9 or later
- pip
- FFmpeg (recommended for media processing)

### Installation

**1. Clone the repository**

```bash
git clone https://github.com/YOUR_USERNAME/audora.git
cd audora
```

**2. Create and activate a virtual environment**

Linux / macOS:

```bash
python3 -m venv venv
source venv/bin/activate
```

Windows:

```bash
python -m venv venv
venv\Scripts\activate
```

**3. Install dependencies**

```bash
pip install -r requirements.txt
```

**4. Launch Audora**

```bash
python app.py
```

**5. Access the application**

Open the following address in your browser:

```text
http://127.0.0.1:5000
```

## Configuration

Audora currently uses a straightforward local setup. Additional configuration options can be introduced as the project evolves.

For production deployments, consider configuring an appropriate WSGI server, reverse proxy, and network access restrictions.

## Roadmap

Potential areas for future development:

- [ ] Persistent playlists and music library
- [ ] Listening history and recently played tracks
- [ ] Advanced equalizer presets
- [ ] Expanded audio effects
- [ ] Queue management
- [ ] Improved media metadata and artwork handling
- [ ] Docker-based deployment
- [ ] Multi-user support

## Contributing

Audora is an evolving open-source project, and contributions are welcome.

If you have ideas for improvements, encounter bugs, or want to introduce new features:

1. Fork the repository.
2. Create a feature branch.
3. Commit your changes.
4. Push your branch.
5. Submit a Pull Request.

For significant changes, consider opening an issue first to discuss the proposed implementation.

## Disclaimer

Audora is an independent, community-oriented software project. It is not affiliated with, endorsed by, or officially associated with YouTube or Google.

The project uses `yt-dlp` for media extraction. Users are responsible for complying with applicable copyright laws, content licensing requirements, and the terms of service of the platforms they access. Only access, stream, or download content that you are legally authorized to use.

## License

Distributed under the MIT License. See the `LICENSE` file for details.

---

<p align="center">
  <strong>Audora</strong>
  <br>
  Listen freely. Sound better.
  <br><br>
  Built for listeners who want more from their music.
</p>