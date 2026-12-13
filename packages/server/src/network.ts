import os from 'node:os';
import QRCode from 'qrcode';

function scoreLanAddress(address: string): number {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  // Docker bridge interfaces commonly use 172.17.x.x - 172.31.x.x -> deprioritize
  if (address.startsWith('172.')) return 3;
  return 2;
}

export function getLanUrls(port: number): string[] {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        candidates.push(entry.address);
      }
    }
  }

  candidates.sort((a, b) => scoreLanAddress(a) - scoreLanAddress(b));
  return candidates.map((ip) => `http://${ip}:${port}`);
}

export async function generateQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'svg',
    margin: 1,
    width: 280,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#ffffff',
    },
  });
}
