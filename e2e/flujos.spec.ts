import { expect, test } from '@playwright/test';

// Key flows of Chambapp local, in order, on one fresh database (npm run e2e:up).
test.describe.configure({ mode: 'serial' });

test('configuración inicial: perfil, jornada, redondeo y primer proyecto', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel('Tu nombre').fill('Ada E2E');
  await page.getByLabel('Nombre del Workspace').fill('Workspace E2E');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(
    'Dale un lugar a tu trabajo',
  );
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('Primer proyecto (opcional)').fill('Proyecto E2E');
  await page.getByRole('button', { name: 'Guardar y abrir Workspace' }).click();
  await expect(page).toHaveURL(/\/resumen/);
  // First visit: the tutorial opens once; skipping it is kept in the profile, so the
  // next tests (new browser contexts) do not see it.
  const welcome = page.getByRole('dialog', { name: '¡Bienvenido a Chambapp!' });
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Siguiente', exact: true }).click();
  const tutorial = page.getByRole('dialog', { name: 'Cronometra lo que haces' });
  await expect(tutorial).toBeVisible();
  await tutorial.getByRole('button', { name: 'Saltar tutorial', exact: true }).click();
  await expect(tutorial).toBeHidden();
  await page.waitForLoadState('networkidle');
});

test('tareas: crear una tarea en el proyecto', async ({ page }) => {
  await page.goto('/tareas');
  await page.getByRole('button', { name: 'Nueva tarea' }).first().click();
  await page.getByLabel('Nombre de la tarea').fill('Tarea E2E');
  await page.getByRole('button', { name: 'Guardar tarea' }).click();
  await expect(page.getByRole('main').getByText('Tarea E2E').first()).toBeVisible();
});

test('fichaje: entrada y salida de jornada', async ({ page }) => {
  await page.goto('/resumen');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Fichar entrada', exact: true }).click();
  await expect(main.getByRole('button', { name: 'Fichar salida', exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Fichar salida', exact: true }).click();
  await expect(main.getByRole('button', { name: 'Fichar entrada', exact: true })).toBeVisible();
});

test('cronómetro: iniciar y detener sobre una tarea', async ({ page }) => {
  await page.goto('/resumen');
  await page.getByRole('banner').getByRole('button', { name: 'Iniciar cronómetro' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tarea').selectOption({ label: 'Proyecto E2E · Tarea E2E' });
  await dialog.getByRole('button', { name: 'Iniciar ahora' }).click();
  await expect(dialog).toBeHidden();
  const banner = page.getByRole('banner');
  await banner.getByRole('button', { name: /Pausar cronómetro/ }).click();
  // Paused: the entry is closed and the timer offers to resume it.
  await expect(banner.getByRole('button', { name: 'Reanudar' })).toBeVisible();
});

// Monday of the current week in Madrid, so the entries show up in the "Semana" view.
const day = (() => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  const date = new Date(`${parts}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
})();

test('partes: crear un parte y otro solapado con vista previa y confirmación', async ({ page }) => {
  const openEntry = async (from: string, to: string, note: string) => {
    await page.goto('/resumen');
    await page.getByRole('button', { name: 'Nuevo registro' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Fecha de inicio').fill(day);
    await dialog.getByLabel('Fecha de fin').fill(day);
    await dialog.getByLabel('Hora exacta de inicio').fill(from);
    await dialog.getByLabel('Hora exacta de fin').fill(to);
    await dialog.getByPlaceholder('¿En qué has trabajado?').fill(note);
    return dialog;
  };
  const first = await openEntry('09:00', '10:00', 'Primer parte E2E');
  await first.getByRole('button', { name: 'Guardar parte' }).click();
  await expect(first).toBeHidden();

  const second = await openEntry('09:30', '11:00', 'Parte solapado E2E');
  // The overlap is previewed before saving; saving confirms the adjustment.
  await expect(second.getByText('Se solapa con otros partes o descansos')).toBeVisible();
  await second.getByRole('button', { name: 'Guardar parte' }).click();
  await expect(second).toBeHidden();
  await page.goto('/partes-de-horas');
  await expect(page.getByText('Parte solapado E2E').first()).toBeVisible();
  await expect(page.getByText('Primer parte E2E').first()).toBeVisible();
});

test('descansos: un descanso recorta el parte que pisa', async ({ page }) => {
  await page.goto('/resumen');
  await page.getByRole('button', { name: 'Descanso', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Día').fill(day);
  await dialog.getByLabel('Inicio').fill('10:15');
  await dialog.getByLabel('Fin').fill('10:30');
  await dialog.getByRole('button', { name: 'Guardar descanso' }).click();
  await expect(page.getByText(/Descanso guardado\. Se ajust/)).toBeVisible();
});

test('semana: porcentajes y exportación CSV', async ({ page }) => {
  await page.goto('/semana');
  await expect(page.getByText('% imputado').first()).toBeVisible();
  await page.getByLabel('Más acciones').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  const text = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(text).toString('utf8')).toContain('Tarea E2E');
});

test('proyectos: crear y archivar un proyecto', async ({ page }) => {
  const name = `Proyecto archivable ${Date.now()}`;
  await page.goto('/proyectos');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Nombre del proyecto').fill(name);
  await form.getByRole('button', { name: 'Guardar proyecto' }).click();
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: `Detalles de ${name}` }).click();
  await page.getByRole('button', { name: 'Archivar', exact: true }).first().click();
  const confirm = page.getByRole('dialog', { name: 'Archivar proyecto' });
  await confirm.getByRole('button', { name: 'Archivar', exact: true }).click();
  await expect(confirm).toBeHidden();
  await page.getByRole('button', { name: /^Archivados \(/ }).click();
  await expect(page.getByRole('button', { name: `Detalles de ${name}` })).toBeVisible();
});

test('copia de seguridad: descargar y volver a importar', async ({ page }) => {
  await page.goto('/ajustes#datos');
  await page.getByLabel('Cifrar con contraseña').uncheck();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar copia' }).click();
  const backup = await download;
  const path = test.info().outputPath('copia.json');
  await backup.saveAs(path);

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar copia' }).click();
  await (await chooser).setFiles(path);
  await expect(page.getByLabel('Vista previa de la importación')).toBeVisible();
  // Restoring first downloads a copy of the current data.
  const safety = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Reemplazar todo' }).click();
  await safety;
  await expect(page.getByLabel('Vista previa de la importación')).toBeHidden();
  await page.goto('/partes-de-horas');
  await expect(page.getByText('Parte solapado E2E').first()).toBeVisible();
});

test('paleta de comandos: Ctrl+K abre tareas y el formulario de partes', async ({ page }) => {
  await page.goto('/resumen');
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
  const search = palette.getByRole('combobox');
  const trigger = page.getByRole('button', { name: 'Buscar acciones, páginas y tareas' });

  // The shortcut is listened for once the workspace has loaded.
  await expect(trigger).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  // Local edition: there is no session to close.
  await search.fill('cerrar sesion');
  await expect(palette.getByText('Nada coincide con «cerrar sesion».')).toBeVisible();

  await search.fill('tarea e2e');
  await expect(palette.getByRole('option').first()).toContainText('Tarea E2E');
  await search.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page).toHaveURL(/\/tareas/);
  await expect(page.getByRole('dialog').getByText('Tarea E2E').first()).toBeVisible();
  await page.keyboard.press('Escape');

  await trigger.click();
  await search.fill('nuevo parte');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/partes-de-horas/);
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Guardar parte' }),
  ).toBeVisible();
});

test('copilot: el tutorial sale una vez y el asistente da la configuración de cada cliente', async ({
  page,
}) => {
  await page.goto('/ajustes#copilot');
  const tour = page.getByRole('dialog', { name: 'Copilot puede usar Chambapp' });
  await expect(tour).toBeVisible();
  // First slide: the close icon and the button share the name.
  await tour.getByRole('button', { name: 'Saltar tutorial', exact: true }).last().click();
  await expect(tour).toBeHidden();

  await page.getByText('Copilot CLI (terminal)').click();
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await page.getByText('Dentro de un contenedor', { exact: true }).click();
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(page.getByText('"mcpServers"').first()).toBeVisible();
  await expect(page.getByText('host.docker.internal:47890/mcp').first()).toBeVisible();
  await page.getByRole('button', { name: 'Ya tiene otros servidores' }).click();
  await expect(page.getByRole('button', { name: 'Copiar solo la entrada' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Comprueba que funciona' })).toBeVisible();
  await page.waitForLoadState('networkidle');

  // Seen: it does not open again.
  await page.reload();
  await expect(page.getByRole('heading', { name: '¿Dónde usas Copilot?' })).toBeVisible();
  await expect(tour).toBeHidden();
});
