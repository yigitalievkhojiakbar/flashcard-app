"""
Flashcard — Telegram Mini App backend
=====================================
Oddiy, xatosiz va Render-friendly backend:

  * Telegram webhook /webhook — requests kutubxonasi orqali (python-telegram-bot'siz,
    chunki u versiyalar orasida tez-tez sindiradi va Render'da crash beradi).
  * /            — Mini App interfeysi
  * /health      — Render health check uchun
  * /api/cards/* — foydalanuvchi kartalarini serverda saqlash (cloud sync)
                   initData Telegram imzosini tekshiradi (BOT_TOKEN berilgan bo'lsa).

Environment o'zgaruvchilari (Render -> Environment):
  BOT_TOKEN   — BotFather tokeni (ixtiyoriy; bo'lmasa ham app ishlaydi)
  WEBAPP_URL  — https://sizning-app.onrender.com (bot tugmasi shu URL'ni ochadi)
"""
import hashlib
import hmac
import json
import logging
import os
import urllib.parse
from datetime import datetime, timezone

import requests
from flask import Flask, jsonify, render_template, request

# ---------------------------------------------------------------- sozlash
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024  # 5 MB

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("flashcards")

BOT_TOKEN = os.environ.get("BOT_TOKEN", "").strip()
WEBAPP_URL = os.environ.get("WEBAPP_URL", "").strip()

# Kartalar saqlanadigan jild (Render free-tier'da reboot bilan tozalanadi —
# client localStorage asosiy manba, server qo'shimcha zaxira sifatida ishlaydi).
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.getcwd(), "data"))
os.makedirs(DATA_DIR, exist_ok=True)

TELEGRAM_API = "https://api.telegram.org/bot{token}/{method}"

# ---------------------------------------------------------------- yordamchi
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _safe_filename(user_id: str) -> str:
    """Fayl nomini xavfsiz qilish (path traversal oldini oladi)."""
    return hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:32] + ".json"


def _user_file(user_id: str) -> str:
    return os.path.join(DATA_DIR, _safe_filename(user_id or "default"))


def _verify_init_data(init_data: str) -> dict | None:
    """
    Telegram WebApp initData ni tekshiradi va user ma'lumotini qaytaradi.

      * BOT_TOKEN berilgan va imzo to'g'ri  -> user ma'lumotlari
      * BOT_TOKEN berilgan va imzo xato     -> None (default user ishlatiladi)
      * BOT_TOKEN berilmagan (dev rejimi)   -> user_id ishonchsiz, lekin ishlaydi
    """
    if not init_data:
        return None

    try:
        # parse_qsl: '+' ni bo'sh joyga, %XX ni belgiga ochadi (Telegram shu formatda yuboradi)
        pairs = dict(urllib.parse.parse_qsl(init_data, keep_blank_values=True))
    except ValueError:
        log.warning("initData formati buzilgan")
        return None

    user_info = None
    if "user" in pairs:
        try:
            user_info = json.loads(pairs["user"])
        except (ValueError, TypeError):
            user_info = None

    if BOT_TOKEN and pairs.get("hash"):
        try:
            # https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
            check_string = "\n".join(
                f"{k}={pairs[k]}"
                for k in sorted(pairs)
                if k != "hash"
            )
            secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
            calculated = hmac.new(secret_key, check_string.encode(), hashlib.sha256).hexdigest()
            if calculated != pairs["hash"]:
                log.warning("initData imzosi mos kelmadi")
                return None
        except Exception:  # noqa: BLE001 — hech qachon 500 qaytarmaslik kerak
            log.exception("initData tekshiruvda xato")
            return None

    return user_info


def _user_id_from_request(body: dict) -> str:
    user_info = _verify_init_data(body.get("init_data", ""))
    if user_info and user_info.get("id"):
        return str(user_info["id"])
    return str(body.get("user_id", "default"))


# ---------------------------------------------------------------- sahifalar
@app.get("/")
def index():
    return render_template("index.html")


@app.get("/health")
def health():
    return jsonify({"status": "ok", "time": now_iso()})


# ---------------------------------------------------------------- Telegram webhook
def _tg_call(method: str, payload: dict) -> None:
    """Telegram API ga xavfsiz chaqiruv — xatoni faqat log qiladi."""
    if not BOT_TOKEN:
        return
    try:
        requests.post(
            TELEGRAM_API.format(token=BOT_TOKEN, method=method),
            json=payload,
            timeout=10,
        )
    except requests.RequestException:
        log.exception("Telegram API chaqiruvi muvaffaqiyatsiz: %s", method)


@app.post("/webhook")
def webhook():
    """Telegram'dan kelgan yangilanishlarni qayta ishlaydi (faqat /start)."""
    update = request.get_json(silent=True) or {}
    try:
        message = update.get("message") or update.get("edited_message") or {}
        chat_id = (message.get("chat") or {}).get("id")
        text = (message.get("text") or "").strip()

        if chat_id and text.startswith("/start"):
            keyboard = {"inline_keyboard": [[{
                "text": "📚 Flashcard'ni ochish",
                "web_app": {"url": WEBAPP_URL},
            }]]} if WEBAPP_URL else {"inline_keyboard": []}

            first_name = (message.get("from") or {}).get("first_name", "")
            _tg_call("sendMessage", {
                "chat_id": chat_id,
                "text": (
                    f"👋 Salom, {first_name}!\n\n"
                    "🧠 Bu — yangi so'z yodlash uchun Flashcard ilovasi.\n"
                    "Spaced Repetition tizimi bilan so'zlarni unutmaysiz.\n\n"
                    "Pastdagi tugmani bosing 👇"
                ),
                "reply_markup": keyboard,
            })
    except Exception:  # noqa: BLE001
        log.exception("webhook ishlov berishda xato")
    return ("ok", 200)


# ---------------------------------------------------------------- API: kartalar
@app.post("/api/cards/get")
def api_cards_get():
    body = request.get_json(silent=True) or {}
    user_id = _user_id_from_request(body)
    path = _user_file(user_id)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return jsonify({"ok": True, "data": data})
        except (ValueError, OSError):
            log.exception("kartalarni o'qishda xato (user=%s)", user_id[:8])
    return jsonify({"ok": True, "data": None})


@app.post("/api/cards/save")
def api_cards_save():
    body = request.get_json(silent=True) or {}
    user_id = _user_id_from_request(body)

    cards = body.get("cards")
    stats = body.get("stats")
    if not isinstance(cards, list):
        return jsonify({"ok": False, "error": "cards ro'yxat bo'lishi kerak"}), 400

    payload = {
        "cards": cards[:5000],  # xavfsizlik chegarasi
        "stats": stats if isinstance(stats, dict) else {},
        "saved_at": now_iso(),
    }
    path = _user_file(user_id)
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, path)  # atomik yozish — yarim fayl qolmaydi
        return jsonify({"ok": True, "saved_at": payload["saved_at"]})
    except OSError:
        log.exception("kartalarni saqlashda xato (user=%s)", user_id[:8])
        return jsonify({"ok": False, "error": "saqlashda xato"}), 500


# ---------------------------------------------------------------- xatolar
@app.errorhandler(404)
def not_found(_e):
    if request.path.startswith("/api/"):
        return jsonify({"ok": False, "error": "topilmadi"}), 404
    return render_template("index.html"), 404


@app.errorhandler(500)
def server_error(_e):
    if request.path.startswith("/api/"):
        return jsonify({"ok": False, "error": "server xatosi"}), 500
    return "Server xatosi", 500


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
