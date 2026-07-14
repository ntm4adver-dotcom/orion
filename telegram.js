/**
 * Orion Trading Bot — Telegram Alert Sender
 * Mirrors TelegramAlertSender.kt
 */

const TelegramSender = (() => {
  function formatPrice(p) {
    if (!p || p === 0) return '0';
    if (p >= 1000) return p.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (p >= 1) return p.toFixed(4);
    if (p >= 0.01) return p.toFixed(5);
    return p.toFixed(8);
  }

  async function sendMessage(token, chatId, text) {
    if (!token || !chatId || !text) return false;
    try {
      const resp = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'HTML'
          })
        }
      );
      const data = await resp.json();
      return data.ok === true;
    } catch (e) {
      console.error('[Telegram] Send error:', e);
      return false;
    }
  }

  async function sendSignalAlert(token, chatIdsString, { symbol, direction, entryPrice, takeProfit, stopLoss, probability, quality, rr, behavior, volumeAnalysis }) {
    if (!token || !chatIdsString) return;
    const emoji = direction === 'Long' ? '🟢' : '🔴';
    const dirAr = direction === 'Long' ? 'صعود 📈' : 'هبوط 📉';

    const text = `
${emoji} <b>إشارة جديدة — ${symbol}</b>

🎯 <b>الاتجاه:</b> ${dirAr}
💵 <b>الدخول:</b> ${formatPrice(entryPrice)}
🏆 <b>الهدف (TP):</b> ${formatPrice(takeProfit)}
🛡️ <b>الوقف (SL):</b> ${formatPrice(stopLoss)}
📊 <b>نسبة الاحتمال:</b> ${probability}%
🏅 <b>جودة الصفقة:</b> ${quality}
⚖️ <b>نسبة R:R:</b> 1:${rr}

📉 <b>تحليل الحجم:</b>
${volumeAnalysis || '—'}

🧠 <b>أسباب الإشارة:</b>
${(behavior || '').substring(0, 300)}...

🤖 <i>Orion Bot — التداول الذكي</i>
`.trim();

    const ids = chatIdsString.split(',').map(s => s.trim()).filter(Boolean);
    for (const id of ids) {
      await sendMessage(token, id, text);
    }
  }

  async function sendStatusAlert(token, chatIdsString, { symbol, direction, status, price }) {
    if (!token || !chatIdsString) return;
    const statusMap = {
      'HIT_TP': { emoji: '✅', text: 'تم تحقيق الهدف (TP)' },
      'HIT_SL': { emoji: '🔴', text: 'تم تفعيل وقف الخسارة (SL)' },
      'ACTIVE': { emoji: '⚡', text: 'تم تفعيل الصفقة' },
      'CANCELLED': { emoji: '❌', text: 'تم إلغاء الصفقة' },
      'REPLACED': { emoji: '🔄', text: 'تم استبدال الصفقة' }
    };
    const { emoji, text: statusText } = statusMap[status] || { emoji: '📌', text: status };
    const dirAr = direction === 'Long' ? 'صعود' : 'هبوط';

    const msg = `
${emoji} <b>${statusText}</b>

💰 <b>العملة:</b> ${symbol}
📊 <b>الاتجاه:</b> ${dirAr}
💵 <b>السعر:</b> ${formatPrice(price)}

🤖 <i>Orion Bot — التداول الذكي</i>
`.trim();

    const ids = chatIdsString.split(',').map(s => s.trim()).filter(Boolean);
    for (const id of ids) {
      await sendMessage(token, id, msg);
    }
  }

  return { sendSignalAlert, sendStatusAlert };
})();
