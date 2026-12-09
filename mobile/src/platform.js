/**
 * Fonctions qui diffèrent entre la version web (navigateur) et
 * l'application Android (Capacitor).
 */
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

/**
 * Scanner de QR code de l'application Android (Google Code Scanner :
 * aucune autorisation caméra à demander).
 * @returns {Promise<string|null>} texte du QR code, null si annulé
 * @throws {Error} code 'SCANNER_INSTALLING' la toute première fois (module en téléchargement)
 */
export async function scanQrCode() {
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
  if (!available) {
    await BarcodeScanner.installGoogleBarcodeScannerModule();
    const err = new Error('Scanner en cours d’installation');
    err.code = 'SCANNER_INSTALLING';
    throw err;
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    return barcodes[0]?.rawValue ?? null;
  } catch (err) {
    if (/cancel/i.test(err?.message ?? '')) return null;
    throw err;
  }
}
