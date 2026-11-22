// Notifikasi Telegram. Tanpa konfigurasi => dilewati (sistem tetap jalan).
export function alertEnabled(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export async function sendAlert(text: string): Promise<boolean> {
  if (!alertEnabled()) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    // Gagal kirim notifikasi tidak boleh menjatuhkan worker; akan dicoba lagi di putaran berikutnya
    return false;
  }
}
