#!/usr/bin/env node
/**
 * Smoke test for the compiled Tauri desktop app (native SQLite bridge).
 *
 * Launches the debug executable with WebView2 remote debugging enabled, drives
 * the real UI through the core POS flow (setup, users, inventory, shift, manual
 * and global discounts with supervisor PIN, sale cancellation) and restarts the
 * process to prove the data persisted in `cajati.sqlite`.
 *
 * Native save/open dialogs are intentionally not automated here; Android and
 * manual desktop checks cover those plugins.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CDP_PORT = Number(process.env.TAURI_SMOKE_CDP_PORT ?? 9222);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;
const ALLOW_RESET = process.env.TAURI_SMOKE_ALLOW_RESET === '1';
const ADMIN_NAME = 'Admin Smoke';
const ADMIN_PIN = '2468';
const SUPERVISOR_NAME = 'Supervisor Smoke';
const SUPERVISOR_PIN = '4321';
const PRODUCT_NAME = 'Café Smoke';

function log(message) {
  console.log(`[tauri-smoke] ${message}`);
}

function defaultExecutable() {
  const relative = path.join(
    'src-tauri',
    'target',
    'debug',
    process.platform === 'win32' ? 'cajati-pos.exe' : 'cajati-pos',
  );
  return path.join(ROOT, relative);
}

function defaultDataDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA ?? path.join(ROOT, '.tmp'), 'mx.devti.cajatipos');
  }
  if (process.platform === 'darwin') {
    return path.join(
      process.env.HOME ?? ROOT,
      'Library',
      'Application Support',
      'mx.devti.cajatipos',
    );
  }
  return path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(process.env.HOME ?? ROOT, '.config'),
    'mx.devti.cajatipos',
  );
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function waitForCdp(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'sin respuesta';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${CDP_URL}/json/version`);
      if (response.ok) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`WebView2 CDP no respondió en ${CDP_URL}: ${lastError}`);
}

async function waitForCdpClose(timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${CDP_URL}/json/version`);
      if (!response.ok) {
        return;
      }
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

function launchApp(executable) {
  const env = { ...process.env };
  if (process.platform === 'win32') {
    const extra = `--remote-debugging-port=${CDP_PORT}`;
    env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
      ? `${env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS} ${extra}`
      : extra;
  } else {
    // WebKitGTK reads this variable to expose remote inspection on Linux.
    env.WEBKIT_INSPECTOR_SERVER = `127.0.0.1:${CDP_PORT}`;
  }
  const child = spawn(executable, [], {
    cwd: path.dirname(executable),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.on('exit', (code, signal) => {
    if (code !== 0 && code !== null) {
      console.error(
        `[tauri-smoke] La app terminó con código ${code} (${signal ?? 'sin señal'}):\n${output}`,
      );
    }
  });
  return child;
}

async function stopApp(child) {
  if (!child || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
  await new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 5_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  await waitForCdpClose();
}

async function connectPage() {
  const browser = await chromium.connectOverCDP(CDP_URL, { timeout: 30_000 });
  const deadline = Date.now() + 60_000;
  let page = null;
  while (Date.now() < deadline) {
    const pages = browser.contexts().flatMap((context) => context.pages());
    page = pages.find((candidate) => !candidate.url().startsWith('devtools://')) ?? pages[0];
    if (page) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!page) {
    await browser.close().catch(() => {});
    throw new Error('No se encontró la página de la WebView de CajaTi POS por CDP.');
  }
  page.setDefaultTimeout(30_000);
  return { browser, page };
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

async function driveInitialFlow(page) {
  await page.locator('#setup-name').fill(ADMIN_NAME);
  await page.locator('#setup-pin').fill(ADMIN_PIN);
  await page.locator('#setup-pin-confirm').fill(ADMIN_PIN);
  await page.getByRole('button', { name: 'Crear administrador' }).click();
  await page.locator('#product-search').waitFor({ state: 'visible', timeout: 60_000 });
  log('Administrador inicial creado y sesión iniciada');

  await clickNav(page, 'Usuarios');
  await page.getByRole('button', { name: 'Nuevo usuario' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre', { exact: true }).fill(SUPERVISOR_NAME);
  await dialog.getByRole('button', { name: /^Supervisor/ }).click();
  await dialog.getByLabel(/PIN inicial/).fill(SUPERVISOR_PIN);
  await dialog.getByRole('button', { name: 'Guardar usuario' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('tbody tr').filter({ hasText: SUPERVISOR_NAME }).waitFor();
  log(`Supervisor creado: ${SUPERVISOR_NAME}`);

  await clickNav(page, 'Inventario');
  await page.getByRole('button', { name: 'Nuevo producto' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre', { exact: true }).fill(PRODUCT_NAME);
  await dialog.getByLabel('SKU', { exact: true }).fill('SMOKE-001');
  await dialog.getByLabel('Código de barras', { exact: true }).fill('750000000002');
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

  await clickNav(page, 'Turnos');
  await page.locator('#opening-cash').fill('500');
  await page.getByRole('button', { name: 'Abrir turno', exact: true }).click();
  await page.getByRole('heading', { name: 'Turno actual' }).waitFor({ state: 'visible' });
  log('Turno abierto con fondo de $500.00');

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
  await paymentDialog
    .locator('select')
    .first()
    .selectOption({ label: `${SUPERVISOR_NAME} (Supervisor)` });
  const authorizerPin = paymentDialog.getByLabel('PIN del autorizador', { exact: true });
  await authorizerPin.fill('0000');
  await paymentDialog.getByRole('button', { name: 'Confirmar cobro' }).click();
  await waitForAlertText(page, 'El PIN del supervisor no es correcto.');
  await authorizerPin.fill(SUPERVISOR_PIN);
  await paymentDialog.getByRole('button', { name: 'Confirmar cobro' }).click();
  const receiptDialog = page.getByRole('dialog');
  await receiptDialog
    .getByRole('button', { name: 'Nueva venta' })
    .waitFor({ state: 'visible', timeout: 30_000 });
  const receiptText = await receiptDialog.innerText();
  if (!/17\.50/.test(receiptText) || !/Descuento/i.test(receiptText)) {
    throw new Error(`El ticket no refleja el descuento manual: ${receiptText.slice(0, 400)}`);
  }
  await receiptDialog.getByRole('button', { name: 'Nueva venta' }).click();
  await receiptDialog.waitFor({ state: 'hidden' });
  log('Venta con descuento manual y PIN incorrecto rechazado');

  await page.getByRole('button', { name: `Agregar ${PRODUCT_NAME} al ticket` }).click();
  await page.getByRole('button', { name: 'Aplicar 10% de descuento global' }).click();
  await page.getByText('Descuento global', { exact: true }).first().waitFor();
  await page.getByRole('button', { name: /Cobrar/ }).click();
  const globalPaymentDialog = page.getByRole('dialog');
  await globalPaymentDialog.getByRole('heading', { name: /18\.00/ }).waitFor();
  await globalPaymentDialog
    .locator('select')
    .first()
    .selectOption({ label: `${SUPERVISOR_NAME} (Supervisor)` });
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

  await clickNav(page, 'Turnos');
  await page.getByRole('button', { name: 'Ventas del turno', exact: true }).click();
  const salesDialog = page.getByRole('dialog');
  await salesDialog.getByRole('heading', { name: 'Ventas del turno' }).waitFor();
  const saleToCancel = salesDialog.locator('li').filter({ hasText: '18.00' });
  await saleToCancel.getByRole('button', { name: /Cancelar venta/ }).click();
  await salesDialog.getByLabel('Motivo de cancelación').fill('Venta de prueba smoke');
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
  log('Cancelación total con PIN devolvió stock/efectivo en el turno');
}

async function verifyAfterRestart(page) {
  await page.getByRole('button', { name: new RegExp(ADMIN_NAME) }).waitFor({
    state: 'visible',
    timeout: 60_000,
  });
  await page.getByRole('button', { name: new RegExp(ADMIN_NAME) }).click();
  await page.locator('#login-pin').fill(ADMIN_PIN);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.locator('#product-search').waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByText('Turno abierto', { exact: true }).waitFor({ state: 'visible' });
  log('Reinicio del proceso: la instalación persiste y permite iniciar sesión');

  await clickNav(page, 'Inventario');
  await page
    .locator('tbody tr')
    .filter({ hasText: PRODUCT_NAME })
    .filter({ hasText: '9' })
    .waitFor();
  log('Catálogo y stock restaurado persistidos en SQLite nativo');

  await clickNav(page, 'Turnos');
  await page.getByRole('heading', { name: 'Turno actual' }).waitFor({ state: 'visible' });
  await page.getByText('Cancelación de venta', { exact: true }).waitFor({ state: 'visible' });
  const shiftText = await page.locator('main').innerText();
  if (!/517\.50/.test(shiftText)) {
    throw new Error('El efectivo esperado persistido no coincide tras reiniciar la app.');
  }
  await page.getByRole('button', { name: 'Ventas del turno', exact: true }).click();
  const salesDialog = page.getByRole('dialog');
  await salesDialog.getByRole('heading', { name: 'Ventas del turno' }).waitFor();
  const cancelledRow = salesDialog.locator('li').filter({ hasText: '18.00' });
  await cancelledRow.getByText('Cancelada', { exact: true }).waitFor();
  if (!(await cancelledRow.innerText()).includes('Venta de prueba smoke')) {
    throw new Error('La venta cancelada no conserva el motivo tras reiniciar.');
  }
  await salesDialog.getByRole('button', { name: 'Cerrar ventas del turno' }).click();
  await salesDialog.waitFor({ state: 'hidden' });
  log('Turno, venta cancelada y motivo persistidos tras reiniciar');
}

async function main() {
  const executable = process.env.TAURI_SMOKE_EXE ?? defaultExecutable();
  const dataDir = process.env.TAURI_SMOKE_DATA_DIR ?? defaultDataDir();
  if (!(await exists(executable))) {
    throw new Error(
      `No se encontró el ejecutable Tauri en ${executable}. Compílalo con "npm run tauri -- build --debug --no-bundle" o define TAURI_SMOKE_EXE.`,
    );
  }
  if (process.platform !== 'win32' && process.platform !== 'linux') {
    log('Aviso: el smoke está pensado para Windows (WebView2) y Linux (WebKitGTK).');
  }
  if (await exists(dataDir)) {
    const entries = await fs.readdir(dataDir);
    if (entries.length > 0) {
      if (!ALLOW_RESET) {
        throw new Error(
          `El directorio de datos ${dataDir} ya contiene datos. Define TAURI_SMOKE_ALLOW_RESET=1 solo si son datos de prueba para reiniciar el smoke.`,
        );
      }
      await fs.rm(dataDir, { recursive: true, force: true });
      log(`Directorio de datos de prueba reiniciado: ${dataDir}`);
    }
  }

  let child = null;
  let browser = null;
  const pageErrors = [];

  try {
    child = launchApp(executable);
    await waitForCdp();
    const connected = await connectPage();
    browser = connected.browser;
    const { page } = connected;
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.locator('#setup-name').waitFor({ state: 'visible', timeout: 60_000 });
    log(`App Tauri iniciada con datos limpios: ${path.basename(executable)}`);
    await driveInitialFlow(page);

    if (pageErrors.length > 0) {
      throw new Error(`Errores de página durante el flujo:\n${pageErrors.join('\n')}`);
    }

    await browser.close().catch(() => {});
    browser = null;
    await stopApp(child);
    child = null;
    log('App cerrada para validar persistencia nativa');

    child = launchApp(executable);
    await waitForCdp();
    const reconnected = await connectPage();
    browser = reconnected.browser;
    const restartedPage = reconnected.page;
    restartedPage.on('pageerror', (error) => pageErrors.push(error.message));
    await verifyAfterRestart(restartedPage);

    if (pageErrors.length > 0) {
      throw new Error(`Errores de página tras reiniciar:\n${pageErrors.join('\n')}`);
    }
    log('Smoke Tauri de escritorio completado correctamente.');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await stopApp(child);
  }
}

main().catch((error) => {
  console.error(
    '[tauri-smoke] FALLÓ:',
    error instanceof Error ? error.stack ?? error.message : error,
  );
  process.exitCode = 1;
});
