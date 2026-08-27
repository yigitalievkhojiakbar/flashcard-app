# 🧠 Flashcard — Telegram Mini App

So'z yodlash uchun zamonaviy Telegram Mini App. **Spaced Repetition** (intervalli takrorlash) tizimi bilan so'zlarni uzoq muddatli yodda saqlaydi.

![Python](https://img.shields.io/badge/Python-3.11-3776AB) ![Flask](https://img.shields.io/badge/Flask-3.0-000000)

---

## ✨ Funksiyalar

| Funksiya | Tavsif |
|---|---|
| 🃏 **Flashcard rejimi** | Kartani aylatib javobni ko'rish |
| 📝 **Test rejimi** | 4 variantdan to'g'risini tanlash |
| ⌨️ **Yozish rejimi** | Javobni yozib tekshirish |
| ⏰ **Spaced Repetition** | Leitner tizimi: xato so'lar tez, to'g'ri so'zlar kamdan-kam takrorlanadi (1→2→4→7→15→30 kun) |
| 📊 **Statistika** | Ketma-ket kunlar (🔥 streak), 7 kunlik grafik, o'zlashtirish darajasi |
| 🔁 **Xatolarni takrorlash** | Sessiya oxirida faqat xato so'zlarni qayta yodlash |
| 🔍 **Qidiruv** | So'zlar orasidan tez topish |
| ✏️ **Tahrirlash** | Har qanday so'zni bosib tahrirlash |
| 📥📤 **Import / Export** | JSON formatida zaxira va ko'chirish |
| ☁️ **Cloud sync** | So'zlar serverda ham saqlanadi (localStorage asosiy manba) |
| 🎨 **Telegram tema** | Qorong'i/ochiq tema avtomatik, haptic tebranish |

## 🛠 Texnologiyalar

- **Backend:** Python 3.11 + Flask + Gunicorn (telegram kutubxonasisiz — deploy'da hech qachon sindirmaydi)
- **Frontend:** Sof HTML/CSS/JS (Telegram WebApp API bilan to'liq integratsiya)
- **Hosting:** Render (free tier)

---

## 📁 Struktura

```
├── main.py              # Flask backend (webhook + API)
├── requirements.txt     # Python kutubxonalari
├── Procfile             # Render/Gunicorn start buyrug'i
├── render.yaml          # Render avtomatik konfiguratsiya
├── runtime.txt          # Python versiyasi
├── templates/
│   └── index.html       # Mini App interfeysi
└── static/
    ├── style.css        # Telegram theme'ga mos stil
    └── script.js        # Ilova mantiqi (SRS, rejimlar, statistika)
```

---

## 🚀 Render'da deploy (qadam-baqadam)

### 1. Reponi GitHub'ga push qiling
```bash
git add .
git commit -m "Flashcard Mini App"
git push origin main
```

### 2. Render'da Web Service yarating
1. [render.com](https://render.com) → **New +** → **Web Service**
2. GitHub reponi ulang: `yigitalievkhojiakbar/flashcard-app`
3. Sozlamalar:
   - **Runtime:** `Python 3` (avtomatik `runtime.txt` dan o'qiladi)
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `gunicorn main:app --bind 0.0.0.0:$PORT --workers 2 --timeout 60`
   - ⚠️ **Root Directory:** bo'sh qoldiring (kod reponing ildizida!)
4. **Create Web Service** → 2-3 daqiqada tayyor.

> `render.yaml` fayli bor — Render ko'p sozlamalarni undan avtomatik oladi.

### 3. Telegram botni sozlash
1. [@BotFather](https://t.me/BotFather) → `/newbot` → bot yarating va **token** oling
2. Render → Service → **Environment** → quyidagilarni qo'shing:

   | Key | Value |
   |---|---|
   | `BOT_TOKEN` | BotFather bergan token |
   | `WEBAPP_URL` | `https://sizning-app.onrender.com` (Render URL'i) |

3. Webhook'ni o'rnating (brauzerda bir marta oching):
   ```
   https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=<WEBAPP_URL>/webhook
   ```
4. Botga `/start` yozing → **"📚 Flashcard'ni ochish"** tugmasi chiqadi!

### 4. (Ixtiyoriy) Mini App tugmasini menyu qilish
BotFather → `/setmenubutton` → URL'ga `WEBAPP_URL` bering — botning pastdagi 📍 tugmasi Mini App'ni ochadi.

---

## 💻 Lokal ishga tushirish

```bash
pip install -r requirements.txt
python main.py
# http://localhost:5000
```

`BOT_TOKEN` berilmasa ham ilova ishlaydi (bot funksiyasisiz, brauzer rejimida).

---

## 🔌 API

| Endpoint | Metod | Tavsif |
|---|---|---|
| `/` | GET | Mini App sahifasi |
| `/health` | GET | Health check |
| `/webhook` | POST | Telegram bot webhook |
| `/api/cards/get` | POST | Foydalanuvchi so'zlarini olish |
| `/api/cards/save` | POST | So'zlarni saqlash (cloud sync) |

`initData` Telegram imzosi HMAC-SHA256 bilan tekshiriladi (BOT_TOKEN berilgan bo'lsa).

---

## ❓ Muhim eslatmalar

- **Ma'lumotlar qayerda saqlanadi?** Asosan telefoningizda (localStorage). Server — qo'shimcha zaxira. Render free tier qayta ishga tushganda server nusxasi tozalanadi, lekin lokal nusxa qoladi.
- **Deploy'da xato chiqsa:** `requirements.txt` bo'sh emasligini, Root Directory bo'sh qoldirilganini va Python runtime tanlanganini tekshiring.

---

## 👨‍💻 Mualliflar

**Xogiakbar** va **Alimova** — ta'lim uchun ❤️ bilan yaratildi.
