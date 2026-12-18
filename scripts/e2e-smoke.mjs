#!/usr/bin/env node
/**
 * Automated browser smoke test for the web (SQLite Wasm + OPFS) build.
 *
 * It serves the production bundle with `vite preview` (COOP/COEP enabled),
 * drives a real Chromium/Chrome/Edge instance through the full POS flow and
 * verifies that data, encrypted backups and authentication survive reloads.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173/';
const SHOULD_SPAWN_SERVER = !process.env.E2E_BASE_URL;
const ADMIN_NAME = 'Admin E2E';
const ADMIN_PIN = '2468';
const SUPERVISOR_NAME = 'Supervisor E2E';
const SUPERVISOR_PIN = '4321';
const PRODUCT_NAME = 'Café E2E';
const TEMP_PRODUCT_NAME = 'Temporal E2E';
const BACKUP_PASSPHRASE = 'E2E-Respaldo-2026!';
const WRONG_PASSPHRASE = 'clave-incorrecta-2026';

const BROWSER_CANDIDATES = [
  process.env.E2E_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

function log(message) {
  console.log(`[e2e] ${message}`);
}

async function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try the next known browser location.
    }
  }
  throw new Error('No Chromium/Chrome/Edge executable found. Set E2E_BROWSER_PATH.');
}

async function waitForServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'sin respuesta';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      const coop = response.headers.get('cross-origin-opener-policy');
      const coep = response.headers.get('cross-origin-embedder-policy');
      if (response.ok && coop && coep) {
        return;
      }
      lastError = `HTTP ${response.status} (COOP=${coop}, COEP=${coep})`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Vite preview no respondió con cabeceras COOP/COEP: ${lastError}`);
}

function startPreviewServer() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  server.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  server.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[e2e] vite preview terminó con código ${code}:\n${output}`);
    }
  });
  return server;
}

async function clickNav(page, label) {
  const nav = page.getByRole('navigation', { name: 'Módulos principales' });
  await nav.getByRole('button', { name: label, exact: true }).click();
}

async function waitForAlertText(page, expected, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const texts = await page.locator('[role="alert"]').allTextContents();
    const match = texts.find((text) => text.includes(expected));
    if (match) {
      return match;
    }
    await page.waitForTimeout(100);
  }
  const texts = await page.locator('[role="alert"]').allTextContents();
  throw new Error(
    `No apareció la alerta esperada "${expected}". Alertas actuales: ${JSON.stringify(texts)}`,
  );
}

async function acceptNextDialog(page) {
  page.once('dialog', (dialog) => {
    void dialog.accept().catch(() => {});
  });
}

async function resetFileInput(page) {
  const input = page.locator('input[type="file"]');
  await input.setInputFiles([]);
}

async function main() {
  const browserPath = await findBrowser();
  log(`Navegador: ${browserPath}`);

  let server = null;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cajati-e2e-'));
  const userDataDir = path.join(tempDir, 'profile');
  const downloadsDir = path.join(tempDir, 'downloads');
  await fs.mkdir(downloadsDir, { recursive: true });

  let context = null;
  const pageErrors = [];
  const consoleErrors = [];

  try {
    if (SHOULD_SPAWN_SERVER) {
      server = startPreviewServer();
    }
    await waitForServer(BASE_URL);
    log(`Servidor listo en ${BASE_URL}`);

    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: browserPath,
      headless: true,
      acceptDownloads: true,
      viewport: { width: 1440, height: 900 },
    });
    const page = context.pages()[0] ?? (await context.newPage());
    page.setDefaultTimeout(20_000);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });

    // 1. Fresh OPFS installation -> first admin setup.
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#setup-name').waitFor({ state: 'visible', timeout: 60_000 });
    log('Paso 1: pantalla de configuración inicial (instalación nueva)');

    const environment = await page.evaluate(() => ({
      isolated: window.crossOriginIsolated,
      hasSharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      hasWebCrypto: Boolean(globalThis.crypto?.subtle),
    }));
    if (!environment.isolated || !environment.hasSharedArrayBuffer || !environment.hasWebCrypto) {
      throw new Error(
        `Entorno web incompleto para SQLite OPFS/WebCrypto: ${JSON.stringify(environment)}`,
      );
    }

    await page.locator('#setup-name').fill(ADMIN_NAME);
    await page.locator('#setup-pin').fill(ADMIN_PIN);
    await page.locator('#setup-pin-confirm').fill(ADMIN_PIN);
    await page.getByRole('button', { name: 'Crear administrador' }).click();
    await page.locator('#product-search').waitFor({ state: 'visible', timeout: 30_000 });
    log('Administrador inicial creado y sesión iniciada');

    const opfsEntries = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const entries = [];
      for await (const [name, handle] of root.entries()) {
        let size = null;
        if (handle.kind === 'file') {
          size = (await handle.getFile()).size;
        }
        entries.push({ name, kind: handle.kind, size });
      }
      return entries;
    });
    log(`OPFS raíz: ${JSON.stringify(opfsEntries)}`);
    if (opfsEntries.length === 0) {
      throw new Error('OPFS está vacío tras crear el administrador; no se usó el VFS persistente.');
    }
    const persistedFile = opfsEntries.find((entry) => entry.kind === 'file' && entry.size > 0);
    if (!persistedFile) {
      throw new Error(`No se encontró archivo SQLite persistido en OPFS: ${JSON.stringify(opfsEntries)}`);
    }

    // 2. Create a supervisor (needed for manual discount authorization).
    await clickNav(page, 'Usuarios');
    await page.getByRole('button', { name: 'Nuevo usuario' }).click();
    const userDialog = page.getByRole('dialog');
    await userDialog.getByLabel('Nombre', { exact: true }).fill(SUPERVISOR_NAME);
    await userDialog.getByRole('button', { name: /^Supervisor/ }).click();
    await userDialog.getByLabel(/PIN inicial/).fill(SUPERVISOR_PIN);
    await userDialog.getByRole('button', { name: 'Guardar usuario' }).click();
    await userDialog.waitFor({ state: 'hidden' });
    await page.locator('tbody tr').filter({ hasText: SUPERVISOR_NAME }).waitFor();
    log(`Supervisor creado: ${SUPERVISOR_NAME}`);

    // 3. Create a product and load stock through the Kardex.
    await clickNav(page, 'Inventario');
    await page.getByRole('button', { name: 'Nuevo producto' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nombre', { exact: true }).fill(PRODUCT_NAME);
    await dialog.getByLabel('SKU', { exact: true }).fill('E2E-001');
    await dialog.getByLabel('Código de barras', { exact: true }).fill('750000000001');
    await dialog.getByLabel('Categoría', { exact: true }).fill('Bebidas');
    await dialog.getByLabel('Costo', { exact: true }).fill('10.00');
    await dialog.getByLabel('Precio', { exact: true }).fill('20.00');
    await dialog.getByRole('button', { name: 'Guardar producto' }).click();
    await dialog.waitFor({ state: 'hidden' });

    const productRow = page.locator('tbody tr').filter({ hasText: PRODUCT_NAME });
    await productRow.waitFor();
    await productRow.getByTitle('Ajustar stock').click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Cantidad', { exact: true }).fill('10');
    await dialog.getByRole('button', { name: 'Registrar movimiento' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await productRow.filter({ hasText: '10' }).waitFor();
    log(`Producto creado con stock: ${PRODUCT_NAME}`);

    // 4. Open a cash shift with an opening fund.
    await clickNav(page, 'Turnos');
    await page.locator('#opening-cash').fill('500');
    await page.getByRole('button', { name: 'Abrir turno', exact: true }).click();
    await page.getByRole('heading', { name: 'Turno actual' }).waitFor({ state: 'visible' });
    log('Turno abierto con fondo de $500.00');

    // 5. Sell with a manual line discount authorized by the supervisor PIN.
    await clickNav(page, 'Caja');
    await page.getByRole('button', { name: `Agregar ${PRODUCT_NAME} al ticket` }).click();
    await page.getByRole('button', { name: `Aplicar descuento manual a ${PRODUCT_NAME}` }).click();
    await page.getByLabel(`Descuento para ${PRODUCT_NAME}`).fill('2.50');
    await page
      .getByRole('listitem')
      .filter({ hasText: PRODUCT_NAME })
      .getByRole('button', { name: 'Aplicar', exact: true })
      .click();
    await page.getByText('Descuento manual', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: /Cobrar/ }).click();
    const paymentDialog = page.getByRole('dialog');
    await paymentDialog.getByRole('heading', { name: /17\.50/ }).waitFor();
    await paymentDialog.getByRole('option', { name: `${SUPERVISOR_NAME} (Supervisor)` }).waitFor({ state: 'attached' });
    await paymentDialog.locator('select').first().selectOption({
      label: `${SUPERVISOR_NAME} (Supervisor)`,
    });
    const authorizerPin = paymentDialog.getByLabel('PIN del autorizador', { exact: true });

    // Negative security check: a wrong supervisor PIN must be rejected.
    await authorizerPin.fill('0000');
    await paymentDialog.getByRole('button', { name: 'Confirmar cobro' }).click();
    const wrongPinAlert = await waitForAlertText(page, 'El PIN del supervisor no es correcto.');
    if (!wrongPinAlert.includes('PIN del supervisor')) {
      throw new Error('No se mostró el error de PIN incorrecto.');
    }
    log('PIN incorrecto rechazado sin completar la venta');

    await authorizerPin.fill(SUPERVISOR_PIN);
    await paymentDialog.getByRole('button', { name: 'Confirmar cobro' }).click();
    const receiptDialog = page.getByRole('dialog');
    await receiptDialog.getByRole('button', { name: 'Nueva venta' }).waitFor({ state: 'visible', timeout: 30_000 });
    const receiptText = await receiptDialog.innerText();
    if (!/17\.50/.test(receiptText) || !/Descuento/i.test(receiptText)) {
      throw new Error(`El ticket no refleja el descuento manual: ${receiptText.slice(0, 400)}`);
    }
    await receiptDialog.getByRole('button', { name: 'Nueva venta' }).click();
    await receiptDialog.waitFor({ state: 'hidden' });
    log('Venta con descuento manual completada y ticket generado');

    // 5b. Second sale using a predefined 10% global discount.
    await page.getByRole('button', { name: `Agregar ${PRODUCT_NAME} al ticket` }).click();
    await page.getByRole('button', { name: 'Aplicar 10% de descuento global' }).click();
    await page.getByText('Descuento global', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: /Cobrar/ }).click();
    const globalPaymentDialog = page.getByRole('dialog');
    await globalPaymentDialog.getByRole('heading', { name: /18\.00/ }).waitFor();
    await globalPaymentDialog.locator('select').first().selectOption({
      label: `${SUPERVISOR_NAME} (Supervisor)`,
    });
    await globalPaymentDialog.getByLabel('PIN del autorizador', { exact: true }).fill(SUPERVISOR_PIN);
    await globalPaymentDialog.getByRole('button', { name: 'Confirmar cobro' }).click();
    const globalReceiptDialog = page.getByRole('dialog');
    await globalReceiptDialog
      .getByRole('button', { name: 'Nueva venta' })
      .waitFor({ state: 'visible', timeout: 30_000 });
    const globalReceiptText = await globalReceiptDialog.innerText();
    if (!/18\.00/.test(globalReceiptText) || !/Descuento/i.test(globalReceiptText)) {
      throw new Error(`El ticket no refleja el descuento global: ${globalReceiptText.slice(0, 400)}`);
    }
    await globalReceiptDialog.getByRole('button', { name: 'Nueva venta' }).click();
    await globalReceiptDialog.waitFor({ state: 'hidden' });
    log('Venta con descuento global predefinido (10%) completada');

    // 5c. Cancel the global-discount sale from the shift UI with supervisor PIN.
    await clickNav(page, 'Turnos');
    await page.getByRole('button', { name: 'Ventas del turno', exact: true }).click();
    let salesDialog = page.getByRole('dialog');
    await salesDialog.getByRole('heading', { name: 'Ventas del turno' }).waitFor();
    const saleToCancel = salesDialog.locator('li').filter({ hasText: '18.00' });
    await saleToCancel.getByRole('button', { name: /Cancelar venta/ }).click();
    await salesDialog.getByLabel('Motivo de cancelación').fill('Venta de prueba E2E');
    await salesDialog
      .getByLabel('Supervisor que autoriza')
      .selectOption({ label: `${SUPERVISOR_NAME} (Supervisor)` });
    await salesDialog.getByLabel('PIN del autorizador').fill(SUPERVISOR_PIN);
    await salesDialog.getByRole('button', { name: 'Confirmar cancelación' }).click();
    await salesDialog.waitFor({ state: 'hidden', timeout: 30_000 });
    await page.getByText(/Venta #\d+ cancelada\./).waitFor({ state: 'visible' });
    await page.getByText('Cancelación de venta', { exact: true }).first().waitFor();
    const shiftTextAfterCancel = await page.locator('main').innerText();
    if (!/517\.50/.test(shiftTextAfterCancel)) {
      throw new Error('El efectivo esperado no reflejó la cancelación de la venta.');
    }

    await page.getByRole('button', { name: 'Ventas del turno', exact: true }).click();
    salesDialog = page.getByRole('dialog');
    await salesDialog.getByRole('heading', { name: 'Ventas del turno' }).waitFor();
    const cancelledSaleRow = salesDialog.locator('li').filter({ hasText: '18.00' });
    await cancelledSaleRow.getByText('Cancelada', { exact: true }).waitFor();
    if (!(await cancelledSaleRow.innerText()).includes('Venta de prueba E2E')) {
      throw new Error('La venta cancelada no muestra el motivo capturado.');
    }
    await salesDialog.getByRole('button', { name: 'Cerrar ventas del turno' }).click();
    await salesDialog.waitFor({ state: 'hidden' });

    await clickNav(page, 'Inventario');
    await page
      .locator('tbody tr')
      .filter({ hasText: PRODUCT_NAME })
      .filter({ hasText: '9' })
      .waitFor();
    log('Cancelación total con PIN devolvió stock y actualizó efectivo esperado');

    // 6. Create an encrypted backup with detached .sig and validate both files.
    await clickNav(page, 'Ajustes');
    await page
      .getByLabel('Contraseña del respaldo', { exact: true })
      .fill(BACKUP_PASSPHRASE);
    await page.getByLabel('Confirmar contraseña', { exact: true }).fill(BACKUP_PASSPHRASE);
    const backupDownloads = [];
    const collectDownload = (download) => backupDownloads.push(download);
    page.on('download', collectDownload);
    await page.getByRole('button', { name: 'Descargar respaldo' }).click();
    const downloadDeadline = Date.now() + 30_000;
    while (backupDownloads.length < 2 && Date.now() < downloadDeadline) {
      await page.waitForTimeout(100);
    }
    page.off('download', collectDownload);
    if (backupDownloads.length !== 2) {
      throw new Error(`Se esperaban 2 descargas (.json y .json.sig), se recibieron ${backupDownloads.length}.`);
    }
    const downloadedFiles = [];
    for (const download of backupDownloads) {
      const filePath = path.join(downloadsDir, download.suggestedFilename());
      await download.saveAs(filePath);
      downloadedFiles.push({ name: download.suggestedFilename(), path: filePath });
    }
    const backupDownload = downloadedFiles.find(
      (file) => file.name.endsWith('.json') && !file.name.endsWith('.sig'),
    );
    const signatureDownload = downloadedFiles.find((file) => file.name.endsWith('.json.sig'));
    if (!backupDownload || !signatureDownload) {
      throw new Error(`Descargas inesperadas: ${JSON.stringify(downloadedFiles)}`);
    }
    const backupPath = backupDownload.path;
    const signaturePath = signatureDownload.path;
    const backupContent = await fs.readFile(backupPath, 'utf8');
    const signatureContent = await fs.readFile(signaturePath, 'utf8');
    const envelope = JSON.parse(backupContent);
    const passphraseWrap = envelope.encrypted?.passphraseWrap;
    const recoveryWrap = envelope.encrypted?.recoveryWrap;
    if (
      envelope.format !== 'cajati-pos-sqlite-backup' ||
      envelope.version !== 3 ||
      envelope.encrypted?.cipher !== 'AES-256-GCM' ||
      envelope.encrypted?.kdf !== 'PBKDF2-HMAC-SHA256' ||
      envelope.encrypted?.iterations !== 600_000 ||
      typeof envelope.encrypted?.iv !== 'string' ||
      typeof envelope.encrypted?.ciphertext !== 'string' ||
      envelope.encrypted.ciphertext.length < 32 ||
      passphraseWrap?.kdf !== 'PBKDF2-HMAC-SHA256' ||
      passphraseWrap?.iterations !== 600_000 ||
      typeof passphraseWrap?.salt !== 'string' ||
      typeof passphraseWrap?.iv !== 'string' ||
      typeof passphraseWrap?.wrappedKey !== 'string' ||
      recoveryWrap?.kdf !== 'PBKDF2-HMAC-SHA256' ||
      recoveryWrap?.iterations !== 600_000 ||
      typeof recoveryWrap?.salt !== 'string' ||
      typeof recoveryWrap?.iv !== 'string' ||
      typeof recoveryWrap?.wrappedKey !== 'string' ||
      passphraseWrap?.salt === recoveryWrap?.salt
    ) {
      throw new Error(`Sobre de respaldo v3 inválido: ${backupContent.slice(0, 300)}`);
    }
    const signature = JSON.parse(signatureContent);
    if (
      signature.format !== 'cajati-pos-backup-signature' ||
      signature.version !== 2 ||
      signature.algorithm !== 'Ed25519' ||
      typeof signature.publicKey !== 'string' ||
      typeof signature.fingerprint !== 'string' ||
      typeof signature.contentSha256 !== 'string' ||
      typeof signature.signature !== 'string' ||
      typeof signature.signedAt !== 'string' ||
      Number.isNaN(new Date(signature.signedAt).getTime())
    ) {
      throw new Error(`Firma de respaldo Ed25519 inválida: ${signatureContent.slice(0, 300)}`);
    }
    await page.getByText(/Respaldo cifrado descargado/).waitFor({ state: 'visible' });
    const recoveryCode = (
      await page.locator('[aria-label="Código de recuperación generado"]').innerText()
    ).trim();
    if (!/^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){7}$/.test(recoveryCode)) {
      throw new Error(`Código de recuperación con formato inesperado: ${recoveryCode}`);
    }
    for (const forbidden of [
      BACKUP_PASSPHRASE,
      recoveryCode,
      recoveryCode.replaceAll('-', ''),
      PRODUCT_NAME,
      SUPERVISOR_NAME,
      ADMIN_NAME,
    ]) {
      if (backupContent.includes(forbidden) || signatureContent.includes(forbidden)) {
        throw new Error(`El respaldo o su firma filtran texto plano: ${forbidden}`);
      }
    }
    log(
      `Respaldo v3 cifrado, código de recuperación y firma .sig Ed25519 descargados: ${backupDownload.name} (${backupContent.length} bytes), ${signatureDownload.name}`,
    );

    // 7. Mutate state, then verify wrong password / missing passphrase / tampered file are rejected.
    await clickNav(page, 'Inventario');
    await page.getByRole('button', { name: 'Nuevo producto' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nombre', { exact: true }).fill(TEMP_PRODUCT_NAME);
    await dialog.getByLabel('SKU', { exact: true }).fill('E2E-TMP');
    await dialog.getByLabel('Costo', { exact: true }).fill('1.00');
    await dialog.getByLabel('Precio', { exact: true }).fill('2.00');
    await dialog.getByRole('button', { name: 'Guardar producto' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('tbody tr').filter({ hasText: TEMP_PRODUCT_NAME }).waitFor();
    log('Estado modificado con producto temporal antes de restaurar');

    const tamperedEnvelope = JSON.parse(backupContent);
    const originalCiphertext = tamperedEnvelope.encrypted.ciphertext;
    const middle = Math.floor(originalCiphertext.length / 2);
    const replacementChar = originalCiphertext[middle] === 'A' ? 'B' : 'A';
    tamperedEnvelope.encrypted.ciphertext =
      originalCiphertext.slice(0, middle) + replacementChar + originalCiphertext.slice(middle + 1);
    const tamperedPath = path.join(downloadsDir, 'respaldo-alterado.json');
    await fs.writeFile(tamperedPath, JSON.stringify(tamperedEnvelope), 'utf8');

    await clickNav(page, 'Ajustes');
    const fileInput = page.locator('input[type="file"]');
    const restorePassphrase = page.getByLabel('Contraseña del respaldo (si está cifrado)', {
      exact: true,
    });
    const restoreRecoveryCode = page.getByLabel('Código de recuperación (si no usas contraseña)', {
      exact: true,
    });

    // 7a. Tampered ciphertext + correct passphrase.
    await restorePassphrase.fill(BACKUP_PASSPHRASE);
    await acceptNextDialog(page);
    await resetFileInput(page);
    await fileInput.setInputFiles(tamperedPath);
    await waitForAlertText(page, 'La contraseña no es correcta o el respaldo fue alterado.');
    log('Respaldo alterado rechazado');

    // 7b. Missing passphrase/recovery code on an encrypted backup.
    await restorePassphrase.fill('');
    await acceptNextDialog(page);
    await resetFileInput(page);
    await fileInput.setInputFiles(backupPath);
    await waitForAlertText(
      page,
      'Este respaldo está protegido: ingresa la contraseña o el código de recuperación.',
    );
    log('Contraseña y código ausentes rechazados');

    // 7c. Wrong passphrase.
    await restorePassphrase.fill(WRONG_PASSPHRASE);
    await acceptNextDialog(page);
    await resetFileInput(page);
    await fileInput.setInputFiles(backupPath);
    await waitForAlertText(page, 'La contraseña no es correcta o el respaldo fue alterado.');
    log('Contraseña incorrecta rechazada');

    // 7d. Wrong recovery code.
    await restorePassphrase.fill('');
    await restoreRecoveryCode.fill('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH');
    await acceptNextDialog(page);
    await resetFileInput(page);
    await fileInput.setInputFiles(backupPath);
    await waitForAlertText(
      page,
      'El código de recuperación no es correcto o el respaldo fue alterado.',
    );
    log('Código de recuperación incorrecto rechazado');

    // 7e. Selecting the .sig and uploading a tampered backup must fail verification.
    const [signatureChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Seleccionar firma (.sig)' }).click(),
    ]);
    await signatureChooser.setFiles(signaturePath);
    await page.getByRole('button', { name: signatureDownload.name }).waitFor();
    await restorePassphrase.fill('');
    await restoreRecoveryCode.fill(recoveryCode);
    await acceptNextDialog(page);
    await resetFileInput(page);
    await fileInput.setInputFiles(tamperedPath);
    await waitForAlertText(page, 'La firma del respaldo no es válida o no corresponde al archivo.');
    log('Firma separada Ed25519 rechazó respaldo alterado');

    // State must remain unchanged after every rejected restore.
    await clickNav(page, 'Inventario');
    await page.locator('tbody tr').filter({ hasText: PRODUCT_NAME }).waitFor();
    await page.locator('tbody tr').filter({ hasText: TEMP_PRODUCT_NAME }).waitFor();
    log('Estado intacto tras restauraciones rechazadas');

    // 8. Successful restore using the recovery code (with selected .sig) replaces the database.
    await clickNav(page, 'Ajustes');
    await page
      .getByLabel('Contraseña del respaldo (si está cifrado)', { exact: true })
      .fill('');
    await page
      .getByLabel('Código de recuperación (si no usas contraseña)', { exact: true })
      .fill(recoveryCode.replaceAll('-', '').toLowerCase());
    await acceptNextDialog(page);
    await resetFileInput(page);
    await page.locator('input[type="file"]').setInputFiles(backupPath);
    await page
      .getByText(/1 productos, 0 clientes, 2 ventas\./)
      .waitFor({ state: 'visible', timeout: 30_000 });
    log('Respaldo v3 restaurado con código de recuperación y firma .sig verificada');

    await clickNav(page, 'Inventario');
    await page.locator('tbody tr').filter({ hasText: PRODUCT_NAME }).waitFor();
    if ((await page.locator('tbody tr').filter({ hasText: TEMP_PRODUCT_NAME }).count()) !== 0) {
      throw new Error('El producto temporal posterior al respaldo sobrevivió a la restauración.');
    }
    log('Restauración reemplazó el estado (producto temporal eliminado)');

    // 9. Reload the page: OPFS data, login, active shift and catalog must persist.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Admin E2E/ }).waitFor({ state: 'visible', timeout: 60_000 });
    log('Recarga completa: la instalación persiste y solicita login');

    await page.getByRole('button', { name: /Admin E2E/ }).click();
    await page.locator('#login-pin').fill(ADMIN_PIN);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.locator('#product-search').waitFor({ state: 'visible', timeout: 30_000 });
    await page.getByText('Turno abierto', { exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
    log('Sesión y turno abierto persistidos tras recarga');

    await clickNav(page, 'Inventario');
    await page.locator('tbody tr').filter({ hasText: PRODUCT_NAME }).waitFor();
    if ((await page.locator('tbody tr').filter({ hasText: TEMP_PRODUCT_NAME }).count()) !== 0) {
      throw new Error('El catálogo restaurado no persistió en OPFS tras recargar.');
    }
    log('Catálogo restaurado persistido en OPFS tras recarga');

    await clickNav(page, 'Turnos');
    await page.getByRole('heading', { name: 'Turno actual' }).waitFor({ state: 'visible' });
    await page.getByText('Cancelación de venta', { exact: true }).waitFor({ state: 'visible' });
    const shiftText = await page.locator('main').innerText();
    if (!/Ventas del turno/i.test(shiftText) || !/Turno actual/i.test(shiftText)) {
      throw new Error('La página de turnos no cargó el resumen persistido.');
    }
    await page.getByRole('button', { name: 'Ventas del turno', exact: true }).click();
    const persistedSalesDialog = page.getByRole('dialog');
    await persistedSalesDialog.getByRole('heading', { name: 'Ventas del turno' }).waitFor();
    await persistedSalesDialog
      .locator('li')
      .filter({ hasText: '18.00' })
      .getByText('Cancelada', { exact: true })
      .waitFor();
    await persistedSalesDialog.getByRole('button', { name: 'Cerrar ventas del turno' }).click();
    await persistedSalesDialog.waitFor({ state: 'hidden' });
    log('Resumen del turno y venta cancelada persistidos tras recarga');

    if (pageErrors.length > 0) {
      throw new Error(`Errores de página durante E2E:\n${pageErrors.join('\n')}`);
    }
    if (consoleErrors.length > 0) {
      log(`Advertencia: errores de consola:\n${consoleErrors.join('\n')}`);
    }

    log('E2E web OPFS completado correctamente.');
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (server) {
      server.kill();
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error('[e2e] FALLÓ:', error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
