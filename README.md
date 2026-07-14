# 🛸 Orion Trading Bot — Web App

> منصة التداول الذكي الكاملة بتقنية HTML/JS/CSS — رفعها على أي سيرفر بدون تغيير أي وظيفة

## 📁 هيكل المشروع

```
orion-web/
├── index.html      — الصفحة الرئيسية (4 صفحات داخل تطبيق SPA)
├── style.css       — نظام التصميم الكامل (Dark Cyber Theme)
├── binance.js      — عميل Binance API (klines, sentiment, top symbols)
├── okx.js          — عميل OKX API (trading, positions, orders)
├── telegram.js     — مرسل إشعارات Telegram
├── analyzer.js     — محرك التحليل التقني الكامل (port من OrionAnalyzer.kt)
├── ai_brain.js     — وحدة الذكاء الاصطناعي (port من AiModelBrain.kt)
├── scanner.js      — محرك الفحص التلقائي (port من OrionScanner.kt)
└── app.js          — المتحكم الرئيسي (port من MainActivity + ViewModel)
```

## 🚀 كيفية تشغيل الموقع

### محلياً (بدون سيرفر):
افتح `index.html` مباشرة في المتصفح — يعمل بشكل كامل!

> **ملاحظة:** للاستفادة من كل الوظائف (خاصة OKX API)، استخدم سيرفر محلي بسبب CORS:
```bash
# Python 3
python -m http.server 8080
# Node.js
npx serve .
```
ثم افتح `http://localhost:8080`

### على الإنترنت:
ارفع الملفات كما هي على:
- **GitHub Pages** — مجاناً
- **Netlify / Vercel** — drag & drop
- **أي استضافة** تدعم الملفات الثابتة

## ✨ الوظائف المحولة

| الوظيفة الأصلية (Android) | المقابل في الويب |
|---------------------------|-----------------|
| `BinanceClient.kt` | `binance.js` |
| `OkxClient.kt` | `okx.js` (HMAC-SHA256 عبر WebCrypto) |
| `TelegramAlertSender.kt` | `telegram.js` |
| `OrionAnalyzer.kt` | `analyzer.js` (كامل) |
| `OrionScanner.kt` | `scanner.js` |
| `AiModelBrain.kt` | `ai_brain.js` |
| `Room Database` | `LocalStorage` |
| `OrionService` (Android Service) | `setInterval` |
| `Google Drive Backup` | تصدير/استيراد JSON |
| `StateFlow / ViewModel` | `AppState` Module |

## 📊 الصفحات

1. **الفاحص (Dashboard)** — تشغيل الفحص التلقائي + السجل الفوري + مؤشرات السوق
2. **الإشارات** — عرض وفلترة جميع الإشارات + إحصائيات Win Rate
3. **التداول الآلي** — إعدادات OKX API + المراكز النشطة + الأوامر المعلقة
4. **المتداول الذكي** — AI Brain + ملفات العملات + حلقة التطور + الباكتيست
5. **الإعدادات** — Telegram + الفلاتر + الاستراتيجيات + النسخ الاحتياطي

## 🔒 الأمان

- مفاتيح API تُخزَّن محلياً في `localStorage` فقط
- توقيع HMAC-SHA256 يتم محلياً في المتصفح عبر `Web Crypto API`
- لا يتم إرسال أي بيانات حساسة لخوادم خارجية

## 🌐 CORS والشبكة

> الموقع يتصل مباشرة بـ APIs التالية:
> - `fapi.binance.com` — بيانات Binance Futures (عامة، لا تحتاج مفتاح)
> - `www.okx.com` — OKX API (تحتاج مفتاح للتداول فقط)
> - `api.alternative.me` — مؤشر الخوف والطمع
> - `api.telegram.org` — إشعارات Telegram

إذا واجهت مشاكل CORS عند الفتح من الملف مباشرة، استخدم سيرفر محلي.
