"""
app.py — Single-file Flask YouTube toolkit

Routes:
  GET /search?q=<query>&limit=5                    — search videos (returns thumbnails)
  GET /info?url=<url|id>                           — metadata + available formats
  GET /download?url=<url|id>                       — download best quality (mp4) to disk
  GET /stream?url=<url|id>&format_id=...           — proxy video stream (seekable when possible)
  GET /audio?url=<url|id>&format_id=...            — proxy audio stream (m4a/webm)
  GET /audio/mp3?url=<url|id>&bitrate=192k         — real-time FFmpeg transcode to MP3
  GET /suggestions?id=<video_id>&limit=10          — related videos
  GET /                                            — renders templates/index.html
  GET /content?ref=<url|id>                        — renders templates/player.html

Setup:
  pip install flask flask-cors yt-dlp requests
  # FFmpeg must be installed on the system for /download, /audio/mp3, and merged streaming
"""

import re
import logging
import subprocess
import threading

import requests
import yt_dlp
from flask import Flask, request, jsonify, Response, stream_with_context, render_template
from flask_cors import CORS

app = Flask(__name__)
CORS(app)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
YT_REFERER = "https://www.youtube.com/"


# ============================================================
# helpers
# ============================================================

def to_url(url_or_id: str) -> str:
    """Accept a full URL or a bare 11-char YouTube video ID."""
    url_or_id = url_or_id.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", url_or_id):
        return f"https://www.youtube.com/watch?v={url_or_id}"
    return url_or_id


def _base_opts(**extra) -> dict:
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
    }
    opts.update(extra)
    return opts


def extract_raw(url_or_id: str, format_selector: str | None = None, **extra_opts) -> dict:
    """
    Extract raw yt-dlp info WITHOUT sanitisation.
    Keeps per-format 'url' fields intact — required for streaming.
    """
    opts = _base_opts(**extra_opts)
    if format_selector:
        opts["format"] = format_selector
    with yt_dlp.YoutubeDL(opts) as ydl:
        return ydl.extract_info(to_url(url_or_id), download=False)


def extract_info(url_or_id: str, **extra_opts) -> dict:
    """Extract sanitised info — for JSON responses (/info)."""
    with yt_dlp.YoutubeDL(_base_opts(**extra_opts)) as ydl:
        info = ydl.extract_info(to_url(url_or_id), download=False)
        return ydl.sanitize_info(info)


# -------- manual format pickers (work on raw info) --------

def find_progressive_format(info: dict) -> dict | None:
    """
    Find a single file with BOTH video + audio (fast, seekable).
    Prefer mp4.
    """
    formats = info.get("formats", [])
    # pass 1: mp4 progressive
    for f in formats:
        if not f.get("url"):
            continue
        if f.get("vcodec", "none") != "none" and f.get("acodec", "none") != "none":
            if f.get("ext") == "mp4":
                return f
    # pass 2: any progressive
    for f in formats:
        if not f.get("url"):
            continue
        if f.get("vcodec", "none") != "none" and f.get("acodec", "none") != "none":
            return f
    return None


def find_dash_streams(info: dict) -> tuple[dict | None, dict | None]:
    """
    Return (best video-only, best audio-only).
    Prefer H.264 for video and AAC-in-m4a for audio (max browser compat).
    """
    formats = info.get("formats", [])

    def is_video_only(f):
        return (f.get("vcodec", "none") != "none"
                and f.get("acodec", "none") == "none"
                and f.get("url"))

    def is_audio_only(f):
        return (f.get("acodec", "none") != "none"
                and f.get("vcodec", "none") == "none"
                and f.get("url"))

    # ---- video ----
    video = None
    # prefer avc
    for f in formats:
        if is_video_only(f) and str(f.get("vcodec", "")).startswith("avc"):
            if video is None or (f.get("height") or 0) > (video.get("height") or 0):
                video = f
    # fallback: any codec
    if video is None:
        for f in formats:
            if is_video_only(f):
                if video is None or (f.get("height") or 0) > (video.get("height") or 0):
                    video = f

    # ---- audio ----
    audio = None
    # prefer aac in m4a
    for f in formats:
        if not is_audio_only(f):
            continue
        acodec = str(f.get("acodec", ""))
        if f.get("ext") == "m4a" or acodec.startswith("mp4a"):
            if audio is None or (f.get("abr") or 0) > (audio.get("abr") or 0):
                audio = f
    # fallback: any audio
    if audio is None:
        for f in formats:
            if is_audio_only(f):
                if audio is None or (f.get("abr") or 0) > (audio.get("abr") or 0):
                    audio = f

    return video, audio


def find_audio_format(info: dict, format_id: str | None = None) -> dict | None:
    """Find best audio-only format, or a specific format_id."""
    formats = info.get("formats", [])
    if format_id:
        for f in formats:
            if f.get("format_id") == format_id and f.get("url"):
                return f
        return None

    audio = None
    for f in formats:
        if not f.get("url"):
            continue
        if f.get("acodec", "none") != "none" and f.get("vcodec", "none") == "none":
            if audio is None or (f.get("abr") or 0) > (audio.get("abr") or 0):
                audio = f
    return audio


# -------- streaming helpers --------

def _proxy_stream(upstream_url: str, content_type: str) -> Response:
    """Range-aware direct proxy of a single-file media stream."""
    headers = {
        "User-Agent": UA,
        "Referer": YT_REFERER,
        "Origin": YT_REFERER.rstrip("/"),
    }
    if "Range" in request.headers:
        headers["Range"] = request.headers["Range"]

    try:
        upstream = requests.get(upstream_url, headers=headers, stream=True, timeout=60)
    except requests.RequestException as e:
        logger.error("upstream request failed: %s", e)
        return jsonify({"error": f"Upstream request failed: {e}"}), 502

    if upstream.status_code >= 400:
        logger.error("upstream returned %s", upstream.status_code)
        return jsonify({"error": f"Upstream returned {upstream.status_code}"}), 502

    resp_headers = {
        "Content-Type": content_type,
        "Accept-Ranges": "bytes",
        "Access-Control-Allow-Origin": "*",
    }
    for h in ("Content-Length", "Content-Range"):
        if h in upstream.headers:
            resp_headers[h] = upstream.headers[h]

    def generate():
        try:
            for chunk in upstream.iter_content(chunk_size=65536):
                if chunk:
                    yield chunk
        finally:
            upstream.close()

    return Response(
        stream_with_context(generate()),
        status=upstream.status_code,
        headers=resp_headers,
        direct_passthrough=True,
    )


def _ffmpeg_merge_stream(video_url: str, audio_url: str) -> Response:
    """
    Merge a DASH video-only + audio-only pair into a fragmented MP4 on the fly
    and stream it to the client. No seeking (fMP4 is live), but works for
    videos that have no progressive format.
    """
    headers_str = (
        f"User-Agent: {UA}\r\n"
        f"Referer: {YT_REFERER}\r\n"
    )
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-analyzeduration", "1M", "-probesize", "1M",
        "-headers", headers_str, "-i", video_url,
        "-headers", headers_str, "-i", audio_url,
        "-c", "copy",
        "-f", "mp4",
        "-movflags", "frag_keyframe+empty_moov+dash+default_base_moof",
        "-",
    ]
    try:
        proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
    except FileNotFoundError:
        return jsonify({"error": "FFmpeg is not installed on the server"}), 500

    def generate():
        try:
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                yield chunk
        finally:
            try:
                proc.stdout.close()
            except Exception:
                pass
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    return Response(
        stream_with_context(generate()),
        mimetype="video/mp4",
        headers={
            "Content-Type": "video/mp4",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        },
        direct_passthrough=True,
    )


# ============================================================
# routes
# ============================================================

@app.route("/search")
def search():
    query = request.args.get("q", "").strip()
    if not query:
        return jsonify({"error": "Missing ?q="}), 400

    try:
        limit = min(int(request.args.get("limit", 5)), 20)
    except ValueError:
        limit = 5

    search_str = f"ytsearch{limit}:{query}"

    try:
        with yt_dlp.YoutubeDL(_base_opts(extract_flat=True)) as ydl:
            result = ydl.extract_info(search_str, download=False)

        videos = []
        for entry in result.get("entries", []):
            if not entry:
                continue
            thumb = entry.get("thumbnail")
            if not thumb and entry.get("thumbnails"):
                thumb = entry["thumbnails"][-1].get("url")
            videos.append({
                "id": entry.get("id"),
                "title": entry.get("title"),
                "url": entry.get("webpage_url"),
                "duration": entry.get("duration"),
                "channel": entry.get("uploader") or entry.get("channel"),
                "thumbnail": thumb,
            })
        return jsonify({"query": query, "count": len(videos), "results": videos})
    except Exception as e:
        logger.exception("Search failed")
        return jsonify({"error": str(e)}), 500


@app.route("/info")
def info():
    target = request.args.get("url") or request.args.get("id")
    if not target:
        return jsonify({"error": "Missing ?url= or ?id="}), 400

    try:
        data = extract_info(target)
        return jsonify({
            "id": data.get("id"),
            "title": data.get("title"),
            "duration": data.get("duration"),
            "uploader": data.get("uploader"),
            "thumbnail": data.get("thumbnail"),
            "webpage_url": data.get("webpage_url"),
            "description": data.get("description"),
            "formats": [
                {
                    "format_id": f.get("format_id"),
                    "ext": f.get("ext"),
                    "resolution": f.get("resolution"),
                    "filesize": f.get("filesize"),
                    "vcodec": f.get("vcodec"),
                    "acodec": f.get("acodec"),
                }
                for f in data.get("formats", [])
            ],
        })
    except Exception as e:
        logger.exception("Info failed")
        return jsonify({"error": str(e)}), 400


@app.route("/download")
def download():
    target = request.args.get("url") or request.args.get("id")
    if not target:
        return jsonify({"error": "Missing ?url= or ?id="}), 400

    outdir = request.args.get("outdir", "downloads")
    opts = _base_opts(
        format="bv*+ba/b",
        merge_output_format="mp4",
        outtmpl=f"{outdir}/%(title)s [%(id)s].%(ext)s",
    )

    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(to_url(target), download=True)
        filepath = info["requested_downloads"][0]["filepath"]
        return jsonify({"status": "ok", "filepath": filepath})
    except Exception as e:
        logger.exception("Download failed")
        return jsonify({"error": str(e)}), 500


@app.route("/stream")
def stream():
    """
    Proxy-stream a video.
      1. If ?format_id= is given and exists -> proxy that URL directly.
      2. Try any progressive (video+audio single file) -> proxy directly (seekable).
      3. Otherwise merge DASH video + audio via FFmpeg -> live stream (no seek).
    """
    target = request.args.get("url") or request.args.get("id")
    if not target:
        return jsonify({"error": "Missing ?url= or ?id="}), 400
    format_id = request.args.get("format_id")

    try:
        info = extract_raw(target)

        # 1. explicit format_id
        if format_id:
            for f in info.get("formats", []):
                if f.get("format_id") == format_id and f.get("url"):
                    ct = f.get("mime_type") or "video/mp4"
                    return _proxy_stream(f["url"], ct)
            return jsonify({"error": f"format_id {format_id!r} not available"}), 404

        # 2. progressive
        prog = find_progressive_format(info)
        if prog and prog.get("url"):
            logger.info("stream: progressive format %s", prog.get("format_id"))
            ct = prog.get("mime_type") or "video/mp4"
            return _proxy_stream(prog["url"], ct)

        # 3. FFmpeg merge fallback
        video, audio = find_dash_streams(info)
        if video and audio and video.get("url") and audio.get("url"):
            logger.info(
                "stream: merging %s + %s via FFmpeg",
                video.get("format_id"), audio.get("format_id"),
            )
            return _ffmpeg_merge_stream(video["url"], audio["url"])

        return jsonify({
            "error": "No streamable format available. "
                     "Try /audio for audio-only or /download to save the file."
        }), 502

    except yt_dlp.utils.DownloadError as e:
        logger.error("yt-dlp stream error: %s", e)
        return jsonify({"error": str(e)}), 502
    except Exception as e:
        logger.exception("Stream failed")
        return jsonify({"error": str(e)}), 500


@app.route("/audio")
def audio_stream():
    target = request.args.get("url") or request.args.get("id")
    if not target:
        return jsonify({"error": "Missing ?url= or ?id="}), 400
    format_id = request.args.get("format_id")

    try:
        info = extract_raw(target)
        fmt = find_audio_format(info, format_id)
        if not fmt or not fmt.get("url"):
            return jsonify({"error": "No audio format available"}), 502

        ext = fmt.get("ext", "m4a")
        content_type = {
            "m4a": "audio/mp4",
            "webm": "audio/webm",
            "mp3": "audio/mpeg",
            "opus": "audio/opus",
        }.get(ext, "audio/mp4")

        return _proxy_stream(fmt["url"], content_type)

    except yt_dlp.utils.DownloadError as e:
        logger.error("yt-dlp audio error: %s", e)
        return jsonify({"error": str(e)}), 502
    except Exception as e:
        logger.exception("Audio stream failed")
        return jsonify({"error": str(e)}), 500


@app.route("/audio/mp3")
def audio_mp3():
    target = request.args.get("url") or request.args.get("id")
    if not target:
        return jsonify({"error": "Missing ?url= or ?id="}), 400

    bitrate = request.args.get("bitrate", "192k")
    format_id = request.args.get("format_id")

    try:
        info = extract_raw(target)
        fmt = find_audio_format(info, format_id)
        if not fmt or not fmt.get("url"):
            return jsonify({"error": "No audio format available"}), 502

        upstream_url = fmt["url"]
        ffmpeg_cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-headers", f"User-Agent: {UA}\r\nReferer: {YT_REFERER}\r\n",
            "-i", upstream_url,
            "-vn", "-f", "mp3", "-b:a", bitrate,
            "-",
        ]
        proc = subprocess.Popen(
            ffmpeg_cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )

        def generate():
            try:
                while True:
                    chunk = proc.stdout.read(65536)
                    if not chunk:
                        break
                    yield chunk
            finally:
                try:
                    proc.stdout.close()
                except Exception:
                    pass
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()

        return Response(
            stream_with_context(generate()),
            mimetype="audio/mpeg",
            headers={
                "Content-Type": "audio/mpeg",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-cache",
            },
            direct_passthrough=True,
        )

    except yt_dlp.utils.DownloadError as e:
        logger.error("yt-dlp mp3 error: %s", e)
        return jsonify({"error": str(e)}), 502
    except Exception as e:
        logger.exception("MP3 stream failed")
        return jsonify({"error": str(e)}), 500


@app.route("/suggestions")
def suggestions():
    video_id = request.args.get("id")
    if not video_id:
        return jsonify({"error": "Missing ?id="}), 400

    try:
        limit = min(int(request.args.get("limit", 10)), 20)
    except ValueError:
        limit = 10

    try:
        meta = extract_info(video_id, extract_flat=True)
        title = meta.get("title", "")
        if not title:
            return jsonify({"error": "Could not fetch video title"}), 502

        search_str = f"ytsearch{limit}:{title}"
        with yt_dlp.YoutubeDL(_base_opts(extract_flat=True)) as ydl:
            result = ydl.extract_info(search_str, download=False)

        items = []
        for entry in result.get("entries", []):
            if not entry or entry.get("id") == video_id:
                continue
            thumb = entry.get("thumbnail")
            if not thumb and entry.get("thumbnails"):
                thumb = entry["thumbnails"][-1].get("url")
            items.append({
                "id": entry.get("id"),
                "title": entry.get("title"),
                "url": entry.get("webpage_url"),
                "thumbnail": thumb,
                "channel": entry.get("uploader") or entry.get("channel"),
                "duration": entry.get("duration"),
            })

        return jsonify({
            "source_id": video_id,
            "source_title": title,
            "suggestions": items,
        })
    except Exception as e:
        logger.exception("Suggestions failed")
        return jsonify({"error": str(e)}), 500


@app.route("/")
def index_url():
    return render_template("index.html")


@app.route("/content")
def player_route():
    return render_template("index.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, threaded=True)