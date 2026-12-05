# 🎧 Audora

### Listen freely. Sound better.

**Audora** is an open-source, ad-free music player frontend built with Python, Flask, and [yt-dlp](https://github.com/yt-dlp/yt-dlp). It provides a clean music-listening experience with powerful audio customization features, built-in equalizer, sound effects, and download capabilities.

Enjoy your favourite music without advertisements, customize your listening experience, and take control of your audio.

---

## ✨ Features

- **🚫 Ad-Free Experience** – Enjoy uninterrupted music playback.
- **🎵 Music Streaming** – Discover and play music using yt-dlp.
- **🎚️ Audio Equalizer** – Customize audio frequencies to match your preferences.
- **🔊 Sound Effects** – Enhance your listening experience with audio effects.
- **⬇️ Music Downloads** – Download audio for offline listening.
- **🌐 Web-Based Interface** – Access your music player through a browser.
- **⚡ Lightweight Backend** – Powered by Python and Flask.
- **🎨 Modern UI** – A clean and user-friendly music player interface.

## 📸 Screenshots

### Main Interface

![Audora Main Interface](screenshots/screen1.png)

### Music Player & Audio Controls

![Audora Music Player](screenshots/screen2.png)

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| Python | Backend development |
| Flask | Web application framework |
| yt-dlp | Media extraction |
| HTML5 | Frontend structure |
| CSS3 | UI styling |
| JavaScript | Frontend interactions |

## 🚀 Getting Started

Follow these instructions to run Audora locally.

### Prerequisites

- Python 3.9+
- pip
- FFmpeg (recommended for audio processing and conversion)

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/audora.git
cd audora
```

### 2. Create a Virtual Environment

```bash
python -m venv venv
```

Activate it:

**Linux / macOS**
```bash
source venv/bin/activate
```

**Windows**
```bash
venv\Scripts\activate
```

### 3. Install Dependencies

```bash
pip install -r requirements.txt
```

### 4. Run the Application

```bash
python app.py
```

### 5. Open in Browser

Visit:

```text
http://127.0.0.1:5000
```

---

## 📁 Project Structure

```text
audora/
│
├── app.py
├── requirements.txt
├── screenshots/
│   ├── screen1.png
│   └── screen2.png
│
├── templates/
│   └── index.html
│
├── static/
│   ├── css/
│   ├── js/
│   └── images/
│
└── README.md
```

*The directory structure above is illustrative; adjust it to match your actual project.*

---

## 🎯 Project Goals

Audora aims to provide an alternative music-listening interface focused on:

- A distraction-free listening experience.
- Greater control over audio quality and sound.
- A lightweight, self-hostable music player.
- Open-source development and community contributions.

## 🤝 Contributing

Contributions, ideas, bug reports, and feature requests are welcome!

1. Fork this repository.
2. Create a new feature branch.
3. Commit your changes.
4. Push your branch.
5. Open a Pull Request.

## ⚖️ Disclaimer

Audora is an independent open-source software project and is not affiliated with, endorsed by, or officially connected to YouTube or Google.

Audora provides a frontend interface and uses third-party tools such as yt-dlp. Users are responsible for ensuring that their use of the software complies with applicable laws, platform terms of service, and copyright requirements. Only download or use content that you are authorized to access and download.

## 📜 License

This project is open-source. See the [LICENSE](LICENSE) file for details.

---

<p align="center">
  <b>🎧 Audora — Listen freely. Sound better.</b>
  <br>
  Made with ❤️ for music lovers.
</p>